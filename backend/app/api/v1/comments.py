"""Note comments endpoints; space viewers may comment."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import Comment, SpaceMember, User
from app.schemas.comments import CommentIn, CommentOut
from app.security.deps import get_current_user, get_note_access, get_space_member
from app.services.comments_service import (
    create_comment,
    may_modify_comment,
    serialize_comment,
)

router = APIRouter(tags=["comments"])


async def _load_comment(db: AsyncSession, comment_id: uuid.UUID) -> Comment:
    comment = await db.get(Comment, comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Comment not found")
    return comment


@router.get("/notes/{note_id}/comments", response_model=list[CommentOut])
async def list_comments(
    note_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict]:
    await get_note_access(db, user, note_id, "read")
    rows = await db.execute(
        select(Comment, User)
        .join(User, User.id == Comment.author_id)
        .where(Comment.note_id == note_id)
        .order_by(Comment.created_at)
    )
    return [serialize_comment(comment, author) for comment, author in rows.all()]


@router.post("/notes/{note_id}/comments", response_model=CommentOut, status_code=201)
async def post_comment(
    note_id: uuid.UUID,
    payload: CommentIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    note = await get_note_access(db, user, note_id, "read")
    return await create_comment(db, user, note, payload.body)


@router.patch("/comments/{comment_id}", response_model=CommentOut)
async def update_comment(
    comment_id: uuid.UUID,
    payload: CommentIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    comment = await _load_comment(db, comment_id)
    note = await get_note_access(db, user, comment.note_id, "read")
    membership: SpaceMember | None = None
    if note.space_id is not None:
        membership = await get_space_member(db, user, note.space_id)
    if not may_modify_comment(comment, note, user, membership):
        raise HTTPException(status_code=403, detail="Not allowed to modify this comment")

    body = payload.body.strip()
    if not body:
        raise HTTPException(status_code=422, detail="Comment body is required")
    comment.body = body
    await db.commit()
    await db.refresh(comment)
    author = await db.get(User, comment.author_id)
    return serialize_comment(comment, author)


@router.delete("/comments/{comment_id}")
async def delete_comment(
    comment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    comment = await _load_comment(db, comment_id)
    note = await get_note_access(db, user, comment.note_id, "read")
    membership: SpaceMember | None = None
    if note.space_id is not None:
        membership = await get_space_member(db, user, note.space_id)
    if not may_modify_comment(comment, note, user, membership):
        raise HTTPException(status_code=403, detail="Not allowed to delete this comment")
    await db.delete(comment)
    await db.commit()
    return {"ok": True}
