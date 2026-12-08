"""Shared spaces: creation, membership, invites and owner safeguards."""
from __future__ import annotations

import secrets
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dateparse import slugify
from app.db.models import Attachment, Note, Space, SpaceMember, SpaceRole, User
from app.security.deps import get_space_member


def serialize_space(space: Space, role: SpaceRole) -> dict:
    return {
        "id": space.id,
        "name": space.name,
        "slug": space.slug,
        "description": space.description,
        "invite_code": space.invite_code,
        "role": role,
        "created_by": space.created_by,
        "created_at": space.created_at,
    }


def serialize_member(member: SpaceMember, user: User) -> dict:
    return {
        "user_id": member.user_id,
        "username": user.username,
        "display_name": user.display_name,
        "role": member.role,
        "joined_at": member.joined_at,
    }


async def get_space(db: AsyncSession, space_id: uuid.UUID) -> Space:
    space = await db.get(Space, space_id)
    if space is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Space not found")
    return space


async def _unique_slug(db: AsyncSession, name: str) -> str:
    base = slugify(name).strip("-")[:180] or "space"
    slug = base
    while await db.scalar(select(Space.id).where(Space.slug == slug)) is not None:
        slug = f"{base}-{secrets.token_hex(3)}"
    return slug


async def create_space(
    db: AsyncSession, user: User, name: str, description: str | None
) -> Space:
    clean_name = name.strip()
    if not clean_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Space name must not be empty",
        )
    space = Space(
        name=clean_name[:200],
        slug=await _unique_slug(db, clean_name),
        description=(description.strip() if description else None),
        invite_code=secrets.token_urlsafe(12),
        created_by=user.id,
    )
    db.add(space)
    await db.flush()
    db.add(SpaceMember(space_id=space.id, user_id=user.id, role=SpaceRole.owner))
    await db.flush()
    return space


async def list_spaces(db: AsyncSession, user: User) -> list[tuple[Space, SpaceRole]]:
    result = await db.execute(
        select(Space, SpaceMember.role)
        .join(SpaceMember, SpaceMember.space_id == Space.id)
        .where(SpaceMember.user_id == user.id)
        .order_by(Space.name)
    )
    return [(space, role) for space, role in result.all()]


async def space_for_member(
    db: AsyncSession, user: User, space_id: uuid.UUID, roles: set[SpaceRole] | None = None
) -> tuple[Space, SpaceMember]:
    member = await get_space_member(db, user, space_id, roles)
    space = await get_space(db, space_id)
    return space, member


async def update_space(
    db: AsyncSession, user: User, space_id: uuid.UUID, changes: dict
) -> Space:
    space, _member = await space_for_member(db, user, space_id, {SpaceRole.owner})
    if "name" in changes and changes["name"] is not None:
        clean = changes["name"].strip()
        if not clean:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Space name must not be empty",
            )
        space.name = clean[:200]
    if "description" in changes:
        value = changes["description"]
        space.description = value.strip() if value else None
    await db.flush()
    return space


async def delete_space(
    db: AsyncSession, user: User, space_id: uuid.UUID
) -> list[str]:
    """Delete a space, returning the storage keys its attachments used."""
    space, _member = await space_for_member(db, user, space_id, {SpaceRole.owner})
    rows = await db.execute(
        select(Attachment.storage_key, Attachment.thumb_storage_key)
        .join(Note, Note.id == Attachment.note_id)
        .where(Note.space_id == space_id)
    )
    keys: list[str] = []
    for storage_key, thumb_storage_key in rows.all():
        keys.append(storage_key)
        if thumb_storage_key:
            keys.append(thumb_storage_key)
    await db.delete(space)
    await db.flush()
    return keys


async def regenerate_invite_code(
    db: AsyncSession, user: User, space_id: uuid.UUID
) -> Space:
    space, _member = await space_for_member(db, user, space_id, {SpaceRole.owner})
    space.invite_code = secrets.token_urlsafe(12)
    await db.flush()
    return space


async def join_space(db: AsyncSession, user: User, invite_code: str) -> Space:
    the_space = await db.scalar(select(Space).where(Space.invite_code == invite_code))
    if the_space is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Invite code is not valid"
        )
    existing = await db.scalar(
        select(SpaceMember.space_id).where(
            SpaceMember.space_id == the_space.id, SpaceMember.user_id == user.id
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Already a member of this space"
        )
    db.add(SpaceMember(space_id=the_space.id, user_id=user.id, role=SpaceRole.editor))
    await db.flush()
    return the_space


async def list_members(
    db: AsyncSession, user: User, space_id: uuid.UUID
) -> list[tuple[SpaceMember, User]]:
    await space_for_member(db, user, space_id)
    result = await db.execute(
        select(SpaceMember, User)
        .join(User, User.id == SpaceMember.user_id)
        .where(SpaceMember.space_id == space_id)
        .order_by(SpaceMember.joined_at)
    )
    return [(member, member_user) for member, member_user in result.all()]


async def _resolve_user(db: AsyncSession, value: str) -> User:
    ident = value.strip()
    result = await db.execute(
        select(User).where(
            (func.lower(User.email) == ident.lower())
            | (func.lower(User.username) == ident.lower())
        )
    )
    found = result.scalars().first()
    if found is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return found


async def _owner_count(db: AsyncSession, space_id: uuid.UUID) -> int:
    count = await db.scalar(
        select(func.count())
        .select_from(SpaceMember)
        .where(SpaceMember.space_id == space_id, SpaceMember.role == SpaceRole.owner)
    )
    return int(count or 0)


async def _get_member_row(
    db: AsyncSession, space_id: uuid.UUID, user_id: uuid.UUID
) -> SpaceMember:
    member = await db.scalar(
        select(SpaceMember).where(
            SpaceMember.space_id == space_id, SpaceMember.user_id == user_id
        )
    )
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found")
    return member


async def add_member(
    db: AsyncSession,
    user: User,
    space_id: uuid.UUID,
    username_or_email: str,
    role: SpaceRole,
) -> tuple[SpaceMember, User]:
    await space_for_member(db, user, space_id, {SpaceRole.owner})
    target = await _resolve_user(db, username_or_email)
    existing = await db.scalar(
        select(SpaceMember.space_id).where(
            SpaceMember.space_id == space_id, SpaceMember.user_id == target.id
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="User is already a member"
        )
    member = SpaceMember(space_id=space_id, user_id=target.id, role=role)
    db.add(member)
    await db.flush()
    return member, target


async def update_member_role(
    db: AsyncSession, user: User, space_id: uuid.UUID, user_id: uuid.UUID, role: SpaceRole
) -> tuple[SpaceMember, User]:
    await space_for_member(db, user, space_id, {SpaceRole.owner})
    member = await _get_member_row(db, space_id, user_id)
    if member.role == SpaceRole.owner and role != SpaceRole.owner:
        if await _owner_count(db, space_id) <= 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Space must keep at least one owner",
            )
    member.role = role
    await db.flush()
    target = await db.get(User, user_id)
    return member, target


async def remove_member(
    db: AsyncSession, user: User, space_id: uuid.UUID, user_id: uuid.UUID
) -> None:
    await space_for_member(db, user, space_id, {SpaceRole.owner})
    member = await _get_member_row(db, space_id, user_id)
    if member.role == SpaceRole.owner and await _owner_count(db, space_id) <= 1:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Space must keep at least one owner",
        )
    await db.delete(member)
    await db.flush()
