"""Geotagged note listing for the map view."""

from __future__ import annotations

import re
import uuid
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Attachment, Note, NoteTag, Tag, User
from app.security.deps import get_space_member
from app.services.notes_service import accessible_filter
from app.services.storage_service import attachment_thumb_url

WHITESPACE = re.compile(r"\s+")


def _snippet(note: Note) -> str:
    text = (note.summary or note.body or "").strip()
    return WHITESPACE.sub(" ", text)[:240]


async def map_notes(
    db: AsyncSession,
    user: User,
    space_id: uuid.UUID | None,
    tag: str | None,
    from_date: date | None,
    to_date: date | None,
) -> list[dict[str, Any]]:
    if space_id is not None:
        await get_space_member(db, user, space_id)

    query = (
        select(Note)
        .where(
            accessible_filter(user, space_id),
            Note.latitude.is_not(None),
            Note.longitude.is_not(None),
        )
        .order_by(Note.entry_date.desc(), Note.created_at.desc())
    )
    if from_date is not None:
        query = query.where(Note.entry_date >= from_date)
    if to_date is not None:
        query = query.where(Note.entry_date <= to_date)
    if tag:
        if space_id is not None:
            tag_scope = Tag.space_id == space_id
        else:
            tag_scope = (Tag.owner_user_id == user.id) & Tag.space_id.is_(None)
        tagged_notes = (
            select(NoteTag.note_id)
            .join(Tag, Tag.id == NoteTag.tag_id)
            .where(Tag.slug == tag, tag_scope)
        )
        query = query.where(Note.id.in_(tagged_notes))

    notes = list((await db.execute(query)).scalars().all())
    if not notes:
        return []
    note_ids = [note.id for note in notes]

    attachment_rows = await db.execute(
        select(Attachment)
        .where(Attachment.note_id.in_(note_ids), Attachment.thumb_storage_key.is_not(None))
        .order_by(Attachment.created_at)
    )
    thumbs: dict[uuid.UUID, str] = {}
    for attachment in attachment_rows.scalars().all():
        if attachment.note_id in thumbs:
            continue
        url = attachment_thumb_url(attachment)
        if url:
            thumbs[attachment.note_id] = url

    items: list[dict[str, Any]] = []
    for note in notes:
        if note.latitude is None or note.longitude is None:
            continue
        items.append(
            {
                "id": note.id,
                "title": note.title,
                "snippet": _snippet(note),
                "entry_date": note.entry_date,
                "latitude": note.latitude,
                "longitude": note.longitude,
                "location_name": note.location_name,
                "thumb_url": thumbs.get(note.id),
            }
        )
    return items
