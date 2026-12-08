"""Comment creation and serialisation with permission helpers."""
from __future__ import annotations

from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Comment, Note, SpaceMember, SpaceRole, User


def serialize_comment(comment: Comment, author: User | None) -> dict[str, Any]:
    return {
        "id": comment.id,
        "note_id": comment.note_id,
        "author": {
            "id": author.id if author else comment.author_id,
            "display_name": author.display_name if author else "Unknown",
            "username": author.username if author else "unknown",
        },
        "body": comment.body,
        "created_at": comment.created_at,
        "updated_at": comment.updated_at,
    }


async def create_comment(
    db: AsyncSession, user: User, note: Note, body: str
) -> dict[str, Any]:
    text = (body or "").strip()
    if not text:
        raise HTTPException(status_code=422, detail="Comment body is required")
    if len(text) > 10000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Comment body is too long",
        )
    comment = Comment(note_id=note.id, author_id=user.id, body=text)
    db.add(comment)
    await db.flush()
    await db.commit()
    await db.refresh(comment)
    return serialize_comment(comment, user)


def may_modify_comment(
    comment: Comment,
    note: Note,
    user: User,
    membership: SpaceMember | None,
) -> bool:
    if comment.author_id == user.id:
        return True
    if note.space_id is None:
        return note.author_id == user.id
    return membership is not None and membership.role == SpaceRole.owner
