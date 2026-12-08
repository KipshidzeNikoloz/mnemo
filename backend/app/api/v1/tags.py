"""Scoped tag CRUD."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import User
from app.schemas.tags import TagIn, TagOut, TagUpdateIn
from app.security.deps import get_current_user
from app.services.tags_service import (
    create_tag,
    delete_tag,
    get_tag_for_write,
    list_tags,
    update_tag,
)

router = APIRouter(prefix="/tags", tags=["tags"])


@router.get("", response_model=list[TagOut])
async def get_tags(
    space_id: uuid.UUID | None = Query(None),
    q: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict]:
    return await list_tags(db, user, space_id, q)


@router.post("", response_model=TagOut, status_code=201)
async def post_tag(
    payload: TagIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    return await create_tag(db, user, payload.name, payload.color, payload.space_id)


@router.patch("/{tag_id}", response_model=TagOut)
async def patch_tag(
    tag_id: uuid.UUID,
    payload: TagUpdateIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    tag = await get_tag_for_write(db, user, tag_id)
    return await update_tag(
        db,
        user,
        tag,
        payload.name,
        payload.color,
        "color" in payload.model_fields_set,
    )


@router.delete("/{tag_id}")
async def remove_tag(
    tag_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    tag = await get_tag_for_write(db, user, tag_id)
    await delete_tag(db, tag)
    return {"ok": True}
