"""Derived-data synchronisation shared by API, worker and bot."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import and_, delete, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.dateparse import extract_hashtags, normalize_tag_name, parse_note_dates, slugify
from app.db.models import Note, NoteDateRef, NoteTag, SpaceMember, SpaceRole, Tag, TagSource, User


def actionable_notes(user: User):
    """Notes the caller owns or may review/edit through a space membership."""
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
                created_at=datetime.now(UTC),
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


async def upsert_note_tags(
    db: AsyncSession,
    note: Note,
    tag_names: list[str] | None,
    *,
    source: TagSource = TagSource.manual,
) -> list[uuid.UUID]:
    """Upsert scoped Tag rows and links, deduping by slug within one call."""
    linked: list[uuid.UUID] = []
    seen: set[str] = set()
    for raw in tag_names or []:
        if not isinstance(raw, str):
            continue
        name = normalize_tag_name(raw)
        if not name:
            continue
        slug = slugify(name)
        if slug in seen:
            continue
        seen.add(slug)
        tag = await _get_or_create_tag(db, note, name, slug)
        await _link_note_tag(db, note.id, tag.id, source)
        linked.append(tag.id)
    await db.flush()
    return linked


async def upsert_ai_tags(db: AsyncSession, note: Note, tag_names: list[str]) -> list[uuid.UUID]:
    """Create/link AI-suggested tags in the note's scope; return linked tag IDs."""
    return await upsert_note_tags(db, note, tag_names, source=TagSource.ai)
