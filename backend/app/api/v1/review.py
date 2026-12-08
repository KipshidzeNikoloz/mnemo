"""Pending AI suggestion review: list, apply selected parts, dismiss."""
from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.notes import sync_note_derived, upsert_ai_tags
from app.db.base import get_db
from app.db.models import (
    Attachment,
    AttachmentKind,
    Note,
    SpaceMember,
    SpaceRole,
    User,
)
from app.security.deps import get_current_user, get_note_access, get_space_member

router = APIRouter(tags=["review"])


class ReviewApplyRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    transcript: Any = None
    title: Any = None
    summary: Any = None
    tags: Any = None
    include_transcript: bool = False
    include_title: bool = False
    include_summary: bool = False
    transcript_body_action: str = "auto"


def _selection(raw: Any, include_flag: bool) -> tuple[bool, str | None]:
    if isinstance(raw, dict):
        include = bool(raw.get("include", include_flag))
        value = raw.get("value")
        return include, value if isinstance(value, str) else None
    if isinstance(raw, str):
        return bool(include_flag), raw
    return bool(include_flag), None


def _tag_selection(raw: Any) -> tuple[bool, list[str], bool]:
    if isinstance(raw, dict):
        include = bool(raw.get("include", True))
        if "values" not in raw:
            return include, [], False
        values = raw.get("values")
        if not isinstance(values, list):
            values = []
        return include, [str(item) for item in values if str(item).strip()], True
    if isinstance(raw, list):
        return True, [str(item) for item in raw if str(item).strip()], True
    return False, [], False


def _actionable_notes(user: User):
    """Notes the caller may review: personal author or owner/author-editor in a space."""
    owner_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == user.id, SpaceMember.role == SpaceRole.owner
    )
    editor_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == user.id, SpaceMember.role == SpaceRole.editor
    )
    return or_(
        and_(Note.space_id.is_(None), Note.author_id == user.id),
        Note.space_id.in_(owner_spaces),
        and_(Note.author_id == user.id, Note.space_id.in_(editor_spaces)),
    )


@router.get("/reviews")
async def list_reviews(
    space_id: uuid.UUID | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    from app.services.notes_service import serialize_note

    query = select(Note).where(
        _actionable_notes(user), Note.pending_suggestion.is_not(None)
    )
    if space_id is not None:
        await get_space_member(db, user, space_id)
        query = query.where(Note.space_id == space_id)
    query = query.order_by(Note.updated_at.desc())
    notes = list((await db.execute(query)).scalars())
    items = [await serialize_note(db, note, user) for note in notes]
    return {"items": items}


@router.post("/notes/{note_id}/review/apply")
async def apply_review(
    note_id: uuid.UUID,
    payload: ReviewApplyRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    from app.services.notes_service import serialize_note

    note = await get_note_access(db, user, note_id, "review")
    pending = note.pending_suggestion if isinstance(note.pending_suggestion, dict) else None
    if pending is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This note has no pending suggestion",
        )

    transcript_body_action = (payload.transcript_body_action or "auto").strip().lower()
    if transcript_body_action not in {"auto", "none", "replace", "append"}:
        raise HTTPException(
            status_code=422,
            detail="transcript_body_action must be auto, none, replace or append",
        )
    include_transcript, transcript_value = _selection(
        payload.transcript, payload.include_transcript
    )
    if include_transcript:
        transcript = transcript_value or pending.get("proposed_transcript")
        if isinstance(transcript, str) and transcript.strip():
            transcript = transcript.strip()
            note.transcript_text = transcript
            attachments = list(
                (
                    await db.execute(
                        select(Attachment).where(
                            Attachment.note_id == note.id,
                            Attachment.kind == AttachmentKind.audio,
                        )
                    )
                ).scalars()
            )
            if len(attachments) == 1:
                attachments[0].transcript = transcript
            if transcript_body_action == "replace":
                note.body = transcript
            elif transcript_body_action == "append":
                existing = (note.body or "").rstrip()
                note.body = f"{existing}\n\n{transcript}".strip() if existing else transcript
            elif transcript_body_action == "auto" and not (note.body or "").strip():
                note.body = transcript

    include_title, title_value = _selection(payload.title, payload.include_title)
    if include_title:
        title = title_value or pending.get("proposed_title")
        if isinstance(title, str) and title.strip():
            note.title = title.strip()

    include_summary, summary_value = _selection(payload.summary, payload.include_summary)
    if include_summary:
        summary = summary_value or pending.get("proposed_summary")
        if isinstance(summary, str) and summary.strip():
            note.summary = summary.strip()

    include_tags, tag_values, tags_explicit = _tag_selection(payload.tags)
    if include_tags:
        values = tag_values if tags_explicit else (pending.get("proposed_tags") or [])
        tag_names = [str(name).strip() for name in values if str(name).strip()]
        if tag_names:
            await upsert_ai_tags(db, note, tag_names)

    note.pending_suggestion = None
    await sync_note_derived(db, note, user.timezone)
    await db.commit()
    await db.refresh(note)
    return await serialize_note(db, note, user)


@router.post("/notes/{note_id}/review/dismiss")
async def dismiss_review(
    note_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    note = await get_note_access(db, user, note_id, "review")
    note.pending_suggestion = None
    await db.commit()
    return {"ok": True}
