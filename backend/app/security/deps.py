"""FastAPI dependencies: cookie authentication, space RBAC and note-level isolation."""
from __future__ import annotations

import uuid
from typing import Literal

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import Note, SpaceMember, SpaceRole, User
from app.security.sessions import COOKIE_NAME, user_for_token


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
        headers={"WWW-Authenticate": "Cookie"},
    )


async def get_current_user(
    request: Request, db: AsyncSession = Depends(get_db)
) -> User:
    session = await user_for_token(db, request.cookies.get(COOKIE_NAME))
    if session is None:
        raise _unauthorized()
    result = await db.execute(select(User).where(User.id == session.user_id))
    user = result.scalar_one_or_none()
    if user is None:
        raise _unauthorized()
    return user


async def get_current_user_optional(
    request: Request, db: AsyncSession = Depends(get_db)
) -> User | None:
    session = await user_for_token(db, request.cookies.get(COOKIE_NAME))
    if session is None:
        return None
    result = await db.execute(select(User).where(User.id == session.user_id))
    return result.scalar_one_or_none()


async def get_space_member(
    db: AsyncSession,
    user: User,
    space_id: uuid.UUID | None,
    roles: set[SpaceRole] | None = None,
) -> SpaceMember | None:
    if space_id is None:
        return None
    result = await db.execute(
        select(SpaceMember).where(
            SpaceMember.space_id == space_id, SpaceMember.user_id == user.id
        )
    )
    member = result.scalar_one_or_none()
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Space not found")
    if roles is not None and member.role not in roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient space role")
    return member


async def get_note_access(
    db: AsyncSession,
    user: User,
    note_id: uuid.UUID,
    permission: Literal["read", "write", "delete", "review"] = "read",
) -> Note:
    """Tenant isolation: personal misses are always 404; space misses are 404 too."""
    result = await db.execute(select(Note).where(Note.id == note_id))
    note = result.scalar_one_or_none()
    if note is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")

    if note.space_id is None:
        if note.author_id != user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")
        return note

    member = await get_space_member(db, user, note.space_id)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")
    if permission == "read":
        return note
    if member.role == SpaceRole.owner:
        return note
    if member.role == SpaceRole.viewer:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient space role")
    if note.author_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Only the space owner may modify this note"
        )
    return note
