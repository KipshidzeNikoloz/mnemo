"""Shared space endpoints with member/role based access control."""
from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import SpaceRole, User
from app.security.deps import get_current_user
from app.services.spaces_service import (
    add_member,
    create_space,
    delete_space,
    join_space,
    list_members,
    list_spaces,
    regenerate_invite_code,
    remove_member,
    serialize_member,
    serialize_space,
    space_for_member,
    update_member_role,
    update_space,
)
from app.services.storage_service import delete_storage_keys

router = APIRouter(prefix="/spaces", tags=["spaces"])


class SpaceCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)


class SpaceUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)


class MemberAddIn(BaseModel):
    username_or_email: str = Field(min_length=1, max_length=320)
    role: SpaceRole


class MemberRoleIn(BaseModel):
    role: SpaceRole


class SpaceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    description: str | None
    invite_code: str
    role: SpaceRole
    created_by: uuid.UUID | None
    created_at: datetime


class MemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: uuid.UUID
    username: str
    display_name: str
    role: SpaceRole
    joined_at: datetime


@router.get("", response_model=list[SpaceOut])
async def get_spaces(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    pairs = await list_spaces(db, user)
    return [serialize_space(space, role) for space, role in pairs]


@router.post("", response_model=SpaceOut, status_code=status.HTTP_201_CREATED)
async def post_space(
    payload: SpaceCreateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    space = await create_space(db, user, payload.name, payload.description)
    await db.commit()
    return serialize_space(space, SpaceRole.owner)


@router.post("/join/{invite_code}", response_model=SpaceOut)
async def post_join_space(
    invite_code: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    space = await join_space(db, user, invite_code)
    await db.commit()
    return serialize_space(space, SpaceRole.editor)


@router.get("/{space_id}/members", response_model=list[MemberOut])
async def get_space_members(
    space_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = await list_members(db, user, space_id)
    return [serialize_member(member, member_user) for member, member_user in rows]


@router.post(
    "/{space_id}/members",
    response_model=MemberOut,
    status_code=status.HTTP_201_CREATED,
)
async def post_space_member(
    space_id: uuid.UUID,
    payload: MemberAddIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    member, target = await add_member(
        db, user, space_id, payload.username_or_email, payload.role
    )
    await db.commit()
    return serialize_member(member, target)


@router.patch("/{space_id}/members/{user_id}", response_model=MemberOut)
async def patch_space_member(
    space_id: uuid.UUID,
    user_id: uuid.UUID,
    payload: MemberRoleIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    member, target = await update_member_role(db, user, space_id, user_id, payload.role)
    await db.commit()
    return serialize_member(member, target)


@router.delete("/{space_id}/members/{user_id}")
async def delete_space_member(
    space_id: uuid.UUID,
    user_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await remove_member(db, user, space_id, user_id)
    await db.commit()
    return {"ok": True}


@router.post("/{space_id}/invite-code/regenerate", response_model=SpaceOut)
async def post_regenerate_invite_code(
    space_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    space = await regenerate_invite_code(db, user, space_id)
    await db.commit()
    return serialize_space(space, SpaceRole.owner)


@router.get("/{space_id}", response_model=SpaceOut)
async def get_space_detail(
    space_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    space, member = await space_for_member(db, user, space_id)
    return serialize_space(space, member.role)


@router.patch("/{space_id}", response_model=SpaceOut)
async def patch_space(
    space_id: uuid.UUID,
    payload: SpaceUpdateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    changes = payload.model_dump(exclude_unset=True)
    space = await update_space(db, user, space_id, changes)
    await db.commit()
    return serialize_space(space, SpaceRole.owner)


@router.delete("/{space_id}")
async def delete_space_endpoint(
    space_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    keys = await delete_space(db, user, space_id)
    await db.commit()
    await delete_storage_keys(keys)
    return {"ok": True}
