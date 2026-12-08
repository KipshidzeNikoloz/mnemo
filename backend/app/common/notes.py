"""Derived-data synchronisation shared by API, worker and bot."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dateparse import extract_hashtags, parse_note_dates, slugify
from app.db.models import Note, NoteDateRef, NoteTag, Tag, TagSource


def _tag_scope(note: Note):
    query = select(Tag)
    if note.space_id is not None:
        return query.where(Tag.space_id == note.space_id)
    return query.where(Tag.owner_user_id == note.author_id, Tag.space_id.is_(None))


async def _get_or_create_tag(db: AsyncSession, note: Note, name: str, slug: str) -> Tag:
    """Insert the tag with ON CONFLICT DO NOTHING, then re-select the winner."""
    query = _tag_scope(note).where(Tag.slug == slug)
    tag = (await db.execute(query)).scalar_one_or_none()
    if tag is not None:
        return tag
    await db.execute(
        pg_insert(Tag)
        .values(
            owner_user_id=None if note.space_id else note.author_id,
            space_id=note.space_id,
            name=name,
            slug=slug,
        )
        .on_conflict_do_nothing()
    )
    return (await db.execute(query)).scalar_one()


async def _link_note_tag(
    db: AsyncSession, note_id: uuid.UUID, tag_id: uuid.UUID, source: TagSource
) -> None:
    await db.execute(
        pg_insert(NoteTag)
        .values(note_id=note_id, tag_id=tag_id, source=source)
        .on_conflict_do_nothing()
    )


async def sync_note_derived(
    db: AsyncSession,
    note: Note,
    timezone_name: str = "UTC",
    extract_tags: bool = True,
) -> None:
    """Idempotently re-sync `/date` refs and inline `#tags`. search_vector is DB-generated."""
    await db.execute(delete(NoteDateRef).where(NoteDateRef.note_id == note.id))
    await db.flush()
    for ref in parse_note_dates(note.body, note.created_at, timezone_name):
        db.add(
            NoteDateRef(
                note_id=note.id,
                target_date=ref.target_date,
                target_time=ref.target_time,
                label=ref.label,
                raw_expression=ref.raw_expression,
                created_at=datetime.now(timezone.utc),
            )
        )
    await db.flush()

    if not extract_tags:
        return
    for name in extract_hashtags(note.body):
        slug = slugify(name)
        tag = await _get_or_create_tag(db, note, name, slug)
        await _link_note_tag(db, note.id, tag.id, TagSource.manual)
    await db.flush()


async def upsert_ai_tags(
    db: AsyncSession, note: Note, tag_names: list[str]
) -> list[uuid.UUID]:
    """Create/link AI-suggested tags in the note's scope; return linked tag IDs."""
    linked: list[uuid.UUID] = []
    for name in tag_names:
        slug = slugify(name)
        tag = await _get_or_create_tag(db, note, name[:120], slug)
        await _link_note_tag(db, note.id, tag.id, TagSource.ai)
        linked.append(tag.id)
    return linked
