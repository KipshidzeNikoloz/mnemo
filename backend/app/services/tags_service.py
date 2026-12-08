"""Scoped tag listing, creation and maintenance."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dateparse import slugify
from app.db.models import NoteTag, SpaceRole, Tag, User
from app.security.deps import get_space_member


def serialize_tag(tag: Tag, count: int = 0) -> dict[str, Any]:
    return {
        "id": tag.id,
        "name": tag.name,
        "slug": tag.slug,
        "color": tag.color,
        "count": int(count),
        "space_id": tag.space_id,
    }


def scope_for(user: User, space_id: uuid.UUID | None):
    if space_id is not None:
        return Tag.space_id == space_id
    return (Tag.owner_user_id == user.id) & Tag.space_id.is_(None)


async def list_tags(
    db: AsyncSession,
    user: User,
    space_id: uuid.UUID | None,
    q: str | None = None,
) -> list[dict[str, Any]]:
    if space_id is not None:
        await get_space_member(db, user, space_id)
    count_col = func.count(NoteTag.note_id)
    query = (
        select(Tag, count_col)
        .outerjoin(NoteTag, NoteTag.tag_id == Tag.id)
        .where(scope_for(user, space_id))
        .group_by(Tag.id)
        .order_by(Tag.name)
    )
    if q:
        pattern = f"%{q.strip()}%"
        query = query.where(or_(Tag.name.ilike(pattern), Tag.slug.ilike(pattern)))
    rows = await db.execute(query)
    return [serialize_tag(tag, count) for tag, count in rows.all()]


async def _tag_in_scope(
    db: AsyncSession, user: User, space_id: uuid.UUID | None, slug: str
) -> Tag | None:
    query = select(Tag).where(scope_for(user, space_id), Tag.slug == slug)
    return (await db.execute(query)).scalar_one_or_none()


async def create_tag(
    db: AsyncSession,
    user: User,
    name: str,
    color: str | None,
    space_id: uuid.UUID | None,
) -> dict[str, Any]:
    cleaned = (name or "").strip().lstrip("#")[:120]
    if not cleaned:
        raise HTTPException(status_code=422, detail="Tag name is required")
    if space_id is not None:
        await get_space_member(db, user, space_id, {SpaceRole.editor, SpaceRole.owner})
    slug = slugify(cleaned)
    if await _tag_in_scope(db, user, space_id, slug) is not None:
        raise HTTPException(status_code=409, detail="Tag already exists in this scope")
    tag = Tag(
        owner_user_id=None if space_id is not None else user.id,
        space_id=space_id,
        name=cleaned,
        slug=slug,
        color=color,
    )
    db.add(tag)
    await db.commit()
    await db.refresh(tag)
    return serialize_tag(tag, 0)


async def get_tag_for_write(
    db: AsyncSession, user: User, tag_id: uuid.UUID
) -> Tag:
    tag = await db.get(Tag, tag_id)
    if tag is None:
        raise HTTPException(status_code=404, detail="Tag not found")
    if tag.space_id is None:
        if tag.owner_user_id != user.id:
            raise HTTPException(status_code=404, detail="Tag not found")
        return tag
    await get_space_member(db, user, tag.space_id, {SpaceRole.owner, SpaceRole.editor})
    return tag


async def update_tag(
    db: AsyncSession,
    user: User,
    tag: Tag,
    name: str | None,
    color: str | None,
    color_set: bool,
) -> dict[str, Any]:
    if name is not None:
        cleaned = name.strip().lstrip("#")[:120]
        if not cleaned:
            raise HTTPException(status_code=422, detail="Tag name is required")
        slug = slugify(cleaned)
        duplicate = select(Tag).where(
            scope_for(user, tag.space_id), Tag.slug == slug, Tag.id != tag.id
        )
        if (await db.execute(duplicate)).scalar_one_or_none() is not None:
            raise HTTPException(status_code=409, detail="Tag already exists in this scope")
        tag.name = cleaned
        tag.slug = slug
    if color_set:
        tag.color = color
    await db.commit()
    await db.refresh(tag)
    count = await db.scalar(
        select(func.count(NoteTag.note_id)).where(NoteTag.tag_id == tag.id)
    )
    return serialize_tag(tag, int(count or 0))


async def delete_tag(db: AsyncSession, tag: Tag) -> None:
    await db.execute(delete(Tag).where(Tag.id == tag.id))
    await db.commit()
