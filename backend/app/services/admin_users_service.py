"""Administrative user, invite and password-reset support operations."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import HTTPException, Request, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    Attachment,
    Note,
    RegistrationInvite,
    Space,
    SpaceMember,
    SpaceRole,
    User,
)
from app.services.storage_service import delete_storage_keys


def frontend_link(request: Request, path: str) -> str:
    return f"{str(request.base_url).rstrip('/')}{path}"


def admin_user_payload(user: User) -> dict[str, Any]:
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "display_name": user.display_name,
        "is_admin": user.is_admin,
        "is_active": user.is_active,
        "disabled_at": user.disabled_at,
        "telegram_linked": user.telegram_user_id is not None,
        "created_at": user.created_at,
    }


def invite_payload(invite: RegistrationInvite) -> dict[str, Any]:
    return {
        "id": invite.id,
        "created_by": invite.created_by,
        "max_uses": invite.max_uses,
        "uses_count": invite.uses_count,
        "expires_at": invite.expires_at,
        "revoked_at": invite.revoked_at,
        "created_at": invite.created_at,
    }


async def active_admin_count(db: AsyncSession, *, exclude_user_id: uuid.UUID | None = None) -> int:
    stmt = (
        select(func.count())
        .select_from(User)
        .where(User.is_admin.is_(True), User.is_active.is_(True))
    )
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    return int(await db.scalar(stmt) or 0)


async def guard_last_admin(db: AsyncSession, user: User) -> None:
    if not (user.is_admin and user.is_active):
        return
    if await active_admin_count(db, exclude_user_id=user.id) == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the last active administrator",
        )


async def delete_user(db: AsyncSession, target: User) -> dict[str, Any]:
    """Remove a user while preserving content owned by other users."""
    await guard_last_admin(db, target)

    rows = await db.execute(
        select(Attachment.storage_key, Attachment.thumb_storage_key)
        .join(Note, Note.id == Attachment.note_id)
        .where(Note.author_id == target.id)
    )
    media_keys: list[str] = []
    for storage_key, thumb_storage_key in rows.all():
        media_keys.append(storage_key)
        if thumb_storage_key:
            media_keys.append(thumb_storage_key)

    replacement = await db.scalar(
        select(User.id)
        .where(
            User.is_admin.is_(True),
            User.is_active.is_(True),
            User.id != target.id,
        )
        .order_by(User.created_at.asc())
        .limit(1)
    )
    if replacement is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete the last active administrator",
        )
    # A space must never lose its last owner when that owner is deleted.
    target_owner_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == target.id,
        SpaceMember.role == SpaceRole.owner,
    )
    spaces_with_other_owner = select(SpaceMember.space_id).where(
        SpaceMember.user_id != target.id,
        SpaceMember.role == SpaceRole.owner,
    )
    sole_owner_space_ids = (
        (await db.execute(target_owner_spaces.except_(spaces_with_other_owner))).scalars().all()
    )
    if sole_owner_space_ids:
        await db.execute(
            pg_insert(SpaceMember)
            .values(
                [
                    {
                        "space_id": space_id,
                        "user_id": replacement,
                        "role": SpaceRole.owner,
                    }
                    for space_id in sole_owner_space_ids
                ]
            )
            .on_conflict_do_update(
                index_elements=[SpaceMember.space_id, SpaceMember.user_id],
                set_={"role": SpaceRole.owner},
            )
        )

    await db.execute(
        update(Space).where(Space.created_by == target.id).values(created_by=replacement)
    )
    await db.execute(delete(RegistrationInvite).where(RegistrationInvite.created_by == target.id))
    note_author = select(Note.author_id).where(Note.id == Attachment.note_id).scalar_subquery()
    await db.execute(
        update(Attachment)
        .where(
            Attachment.uploader_id == target.id,
            Attachment.note_id.in_(select(Note.id).where(Note.author_id != target.id)),
        )
        .values(uploader_id=note_author)
    )
    await db.execute(delete(Note).where(Note.author_id == target.id))
    await db.execute(delete(User).where(User.id == target.id))
    await db.commit()
    await delete_storage_keys(media_keys)
    return {"ok": True}
