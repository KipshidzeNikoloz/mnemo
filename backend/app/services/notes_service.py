"""Note creation, serialisation and tenant-scoped query helpers."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import func, inspect as sa_inspect, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import ColumnElement

from app.common.dateparse import local_today, normalize_tag_name, slugify
from app.common.notes import sync_note_derived
from app.db.models import (
    Attachment,
    AttachmentKind,
    Comment,
    JobStatus,
    LocationSource,
    Note,
    NoteDateRef,
    NoteSource,
    NoteTag,
    ProcessingJob,
    SpaceRole,
    Tag,
    TagSource,
    User,
)
from app.security.deps import get_space_member
from app.services.storage_service import (
    attachment_thumb_url,
    attachment_url,
    delete_storage_keys,
    save_uploads,
)

LOCATION_KEYS = ("location_name", "latitude", "longitude", "location_source")

MAX_TITLE_CHARS = 200
MAX_BODY_CHARS = 100_000
MAX_SUMMARY_CHARS = 5_000
MAX_TRANSCRIPT_CHARS = 100_000

EMPTY_NOTE_DETAIL = "Note must contain text or an attachment"


def _bad(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detail)


def _bounded(value: Any, field: str, limit: int) -> str:
    text = str(value)
    if len(text) > limit:
        raise _bad(f"{field} must be at most {limit} characters")
    return text


def _optional_text(value: Any, field: str, limit: int) -> str | None:
    if value is None or value == "":
        return None
    text = _bounded(value, field, limit).strip()
    return text or None


def ensure_note_has_content(
    *,
    body: str | None,
    title: str | None = None,
    summary: str | None = None,
    transcript_text: str | None = None,
    attachment_count: int = 0,
    location_name: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
) -> None:
    """Reject notes that carry no text, attachment or location."""
    has_text = any(
        value and value.strip()
        for value in (body, title, summary, transcript_text, location_name)
    )
    if has_text or attachment_count > 0 or latitude is not None or longitude is not None:
        return
    raise _bad(EMPTY_NOTE_DETAIL)


def coerce_uuid(value: Any, field: str = "space_id") -> uuid.UUID | None:
    if value is None or value == "":
        return None
    if isinstance(value, uuid.UUID):
        return value
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        raise _bad(f"Invalid {field}") from None


def parse_entry_date(value: Any) -> date | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise _bad("Invalid entry_date; expected YYYY-MM-DD") from None


def _coordinate(value: Any, field: str, minimum: float, maximum: float) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise _bad(f"Invalid {field}")
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise _bad(f"Invalid {field}") from None
    if number < minimum or number > maximum:
        raise _bad(f"{field} is out of range")
    return number


def validate_coordinates(latitude: Any, longitude: Any) -> tuple[float | None, float | None]:
    lat = _coordinate(latitude, "latitude", -90.0, 90.0)
    lng = _coordinate(longitude, "longitude", -180.0, 180.0)
    if (lat is None) != (lng is None):
        raise _bad("latitude and longitude must be provided together")
    return lat, lng


def _location_source(value: Any, fallback: LocationSource) -> LocationSource:
    if value is None:
        return fallback
    if isinstance(value, LocationSource):
        return value
    try:
        return LocationSource(str(value))
    except ValueError:
        raise _bad("Invalid location_source") from None


def resolve_location_snapshot(
    payload: dict[str, Any], user: User
) -> dict[str, Any]:
    """New-note location semantics: explicit keys win, else snapshot user defaults."""
    explicit = any(key in payload for key in LOCATION_KEYS)
    if explicit:
        source = _location_source(payload.get("location_source"), LocationSource.manual)
        name = payload.get("location_name")
        name = str(name) if name not in (None, "") else None
        lat, lng = validate_coordinates(payload.get("latitude"), payload.get("longitude"))
        if source == LocationSource.none:
            return {
                "location_name": None,
                "latitude": None,
                "longitude": None,
                "location_source": LocationSource.none,
            }
        if lat is None and lng is None and name is None:
            source = LocationSource.none
        return {
            "location_name": name,
            "latitude": lat,
            "longitude": lng,
            "location_source": source,
        }
    if (
        user.auto_attach_location
        and user.default_latitude is not None
        and user.default_longitude is not None
    ):
        try:
            lat, lng = validate_coordinates(
                user.default_latitude, user.default_longitude
            )
        except HTTPException:
            lat, lng = None, None
        if lat is not None and lng is not None:
            return {
                "location_name": user.default_location_name,
                "latitude": lat,
                "longitude": lng,
                "location_source": LocationSource.account_default,
            }
    return {
        "location_name": None,
        "latitude": None,
        "longitude": None,
        "location_source": LocationSource.none,
    }


async def attach_manual_tags(
    db: AsyncSession, note: Note, names: list[str] | None
) -> None:
    """Upsert scoped Tag rows and manual NoteTag links, deduping by slug."""
    seen: set[str] = set()
    for raw in names or []:
        if not isinstance(raw, str):
            continue
        name = normalize_tag_name(raw)
        if not name:
            continue
        slug = slugify(name)
        if slug in seen:
            continue
        seen.add(slug)
        query = select(Tag)
        if note.space_id is not None:
            query = query.where(Tag.space_id == note.space_id)
        else:
            query = query.where(
                Tag.owner_user_id == note.author_id, Tag.space_id.is_(None)
            )
        tag = (await db.execute(query.where(Tag.slug == slug))).scalar_one_or_none()
        if tag is None:
            from sqlalchemy.dialects.postgresql import insert as pg_insert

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
            tag = (await db.execute(query.where(Tag.slug == slug))).scalar_one()
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        await db.execute(
            pg_insert(NoteTag)
            .values(note_id=note.id, tag_id=tag.id, source=TagSource.manual)
            .on_conflict_do_nothing()
        )
    await db.flush()


async def create_note(
    db: AsyncSession,
    user: User,
    payload: dict[str, Any],
    uploads: list | None = None,
    source: NoteSource = NoteSource.web,
    telegram_message: tuple[int, int] | None = None,
    commit: bool = True,
    written_keys_out: list[str] | None = None,
) -> Note:
    """Validate and persist a note plus its uploads.

    With ``commit=False`` the transaction stays open: the caller owns the
    commit/rollback and must clean up ``written_keys_out`` on failure.
    """
    if not isinstance(payload, dict):
        raise _bad("payload must be a JSON object")

    title = _optional_text(payload.get("title"), "title", MAX_TITLE_CHARS)
    body_value = payload.get("body")
    body = "" if body_value is None else _bounded(body_value, "body", MAX_BODY_CHARS)
    summary = _optional_text(payload.get("summary"), "summary", MAX_SUMMARY_CHARS)
    transcript_text = _optional_text(
        payload.get("transcript_text"), "transcript_text", MAX_TRANSCRIPT_CHARS
    )

    entry_date = parse_entry_date(payload.get("entry_date")) or local_today(user.timezone)
    space_id = coerce_uuid(payload.get("space_id"))
    if space_id is not None:
        await get_space_member(db, user, space_id, {SpaceRole.editor, SpaceRole.owner})

    auto_process = payload.get("auto_process", True)
    if auto_process is None:
        auto_process = True
    elif isinstance(auto_process, str):
        auto_process = auto_process.strip().lower() not in {"false", "0", "no", "off", ""}
    else:
        auto_process = bool(auto_process)

    location = resolve_location_snapshot(payload, user)
    # Telegram creates empty placeholders that receive location fields right
    # after insertion, so the content rule applies to user-facing web notes.
    if source == NoteSource.web:
        ensure_note_has_content(
            body=body,
            title=title,
            summary=summary,
            transcript_text=transcript_text,
            attachment_count=len(uploads or []),
            location_name=location.get("location_name"),
            latitude=location.get("latitude"),
            longitude=location.get("longitude"),
        )
    tags = payload.get("tags")
    if tags is None:
        tags = payload.get("tag_names")
    if tags is not None and not isinstance(tags, (list, tuple)):
        raise _bad("tags must be a list of names")

    note = Note(
        author_id=user.id,
        space_id=space_id,
        title=title,
        body=body,
        summary=summary,
        transcript_text=transcript_text,
        entry_date=entry_date,
        source=source,
        **location,
    )
    if telegram_message is not None:
        note.telegram_chat_id = telegram_message[0]
        note.telegram_msg_id = telegram_message[1]

    written_keys = written_keys_out if written_keys_out is not None else []
    try:
        db.add(note)
        await db.flush()

        await sync_note_derived(db, note, user.timezone or "UTC")
        await attach_manual_tags(db, note, list(tags) if tags else None)

        attachments = await save_uploads(db, user, note.id, list(uploads or []))
        for attachment in attachments:
            written_keys.append(attachment.storage_key)
            if attachment.thumb_storage_key:
                written_keys.append(attachment.thumb_storage_key)

        if auto_process:
            audio_ids = [
                attachment.id
                for attachment in attachments
                if attachment.kind == AttachmentKind.audio
            ]
            from app.services.job_service import enqueue_jobs_for_note

            await enqueue_jobs_for_note(
                db,
                note,
                audio_attachment_ids=audio_ids or None,
            )
        if commit:
            await db.commit()
    except Exception:
        if commit:
            await db.rollback()
            if written_keys:
                await delete_storage_keys(written_keys)
        raise

    if commit:
        await db.refresh(note)
    return note


def accessible_filter(
    user: User, space_id: uuid.UUID | None, *, include_deleted: bool = False
) -> ColumnElement[bool]:
    """SQL predicate for notes visible in the current scope.

    Deleted notes are excluded unless ``include_deleted`` is requested (trash).
    """
    if space_id is not None:
        scope: ColumnElement[bool] = Note.space_id == space_id
    else:
        scope = (Note.author_id == user.id) & Note.space_id.is_(None)
    if include_deleted:
        return scope
    return scope & Note.deleted_at.is_(None)


async def _author_map(db: AsyncSession, notes: list[Note]) -> dict[uuid.UUID, User]:
    author_ids = {note.author_id for note in notes}
    if not author_ids:
        return {}
    rows = await db.execute(select(User).where(User.id.in_(author_ids)))
    return {author.id: author for author in rows.scalars().all()}


def _author_out(user: User | None) -> dict[str, Any]:
    if user is None:
        return {"id": None, "display_name": "Unknown", "username": "unknown"}
    return {
        "id": user.id,
        "display_name": user.display_name,
        "username": user.username,
    }


def _attachment_out(attachment: Attachment) -> dict[str, Any]:
    return {
        "id": attachment.id,
        "kind": attachment.kind.value
        if isinstance(attachment.kind, AttachmentKind)
        else str(attachment.kind),
        "mime_type": attachment.mime_type,
        "original_filename": attachment.original_filename,
        "size_bytes": attachment.size_bytes,
        "duration_seconds": attachment.duration_seconds,
        "transcript": attachment.transcript,
        "url": attachment_url(attachment),
        "thumb_url": attachment_thumb_url(attachment),
    }


async def _refresh_expired(db: AsyncSession, notes: list[Note]) -> None:
    """Reload server-generated columns (e.g. updated_at) before reading them.

    ``updated_at`` uses an ``onupdate`` SQL expression, so SQLAlchemy expires it
    after a flush/commit. Reading it lazily in async code would raise
    ``MissingGreenlet``; only the affected instances are refreshed.
    """
    for note in notes:
        state = sa_inspect(note)
        if state.expired_attributes:
            await db.refresh(note)


async def serialize_notes(
    db: AsyncSession, notes: list[Note], viewer: User
) -> list[dict[str, Any]]:
    """Serialise a batch with bulk lookups (no per-note N+1 queries)."""
    if not notes:
        return []
    await _refresh_expired(db, notes)
    ids = [note.id for note in notes]
    authors = await _author_map(db, notes)

    tag_rows = await db.execute(
        select(NoteTag.note_id, Tag)
        .join(Tag, Tag.id == NoteTag.tag_id)
        .where(NoteTag.note_id.in_(ids))
        .order_by(Tag.name)
    )
    tags_by_note: dict[uuid.UUID, list[dict[str, Any]]] = {note_id: [] for note_id in ids}
    for note_id, tag in tag_rows.all():
        tags_by_note[note_id].append(
            {
                "id": tag.id,
                "name": tag.name,
                "slug": tag.slug,
                "color": tag.color,
            }
        )

    attachment_rows = await db.execute(
        select(Attachment)
        .where(Attachment.note_id.in_(ids))
        .order_by(Attachment.created_at)
    )
    attachments_by_note: dict[uuid.UUID, list[dict[str, Any]]] = {
        note_id: [] for note_id in ids
    }
    for attachment in attachment_rows.scalars().all():
        attachments_by_note[attachment.note_id].append(_attachment_out(attachment))

    ref_rows = await db.execute(
        select(NoteDateRef)
        .where(NoteDateRef.note_id.in_(ids))
        .order_by(NoteDateRef.target_date, NoteDateRef.created_at)
    )
    refs_by_note: dict[uuid.UUID, list[dict[str, Any]]] = {note_id: [] for note_id in ids}
    for ref in ref_rows.scalars().all():
        refs_by_note[ref.note_id].append(
            {
                "target_date": ref.target_date,
                "target_time": ref.target_time,
                "label": ref.label,
                "raw_expression": ref.raw_expression,
            }
        )

    comment_rows = await db.execute(
        select(Comment.note_id, func.count(Comment.id))
        .where(Comment.note_id.in_(ids))
        .group_by(Comment.note_id)
    )
    comment_counts = {note_id: count for note_id, count in comment_rows.all()}

    job_rows = await db.execute(
        select(ProcessingJob)
        .where(
            ProcessingJob.note_id.in_(ids),
            ProcessingJob.status.in_([JobStatus.queued, JobStatus.running]),
        )
        .order_by(ProcessingJob.created_at.desc())
    )
    active_jobs: dict[uuid.UUID, dict[str, Any]] = {}
    for job in job_rows.scalars().all():
        active_jobs.setdefault(
            job.note_id,
            {
                "id": job.id,
                "stage": job.stage.value
                if hasattr(job.stage, "value")
                else str(job.stage),
                "status": job.status.value
                if hasattr(job.status, "value")
                else str(job.status),
            },
        )

    result: list[dict[str, Any]] = []
    for note in notes:
        result.append(
            {
                "id": note.id,
                "author": _author_out(authors.get(note.author_id)),
                "space_id": note.space_id,
                "title": note.title,
                "body": note.body,
                "summary": note.summary,
                "transcript_text": note.transcript_text,
                "entry_date": note.entry_date,
                "location_name": note.location_name,
                "latitude": note.latitude,
                "longitude": note.longitude,
                "location_source": note.location_source.value
                if hasattr(note.location_source, "value")
                else str(note.location_source),
                "source": note.source.value
                if hasattr(note.source, "value")
                else str(note.source),
                "tags": tags_by_note.get(note.id, []),
                "attachments": attachments_by_note.get(note.id, []),
                "date_refs": refs_by_note.get(note.id, []),
                "comments_count": int(comment_counts.get(note.id, 0)),
                "active_job": active_jobs.get(note.id),
                "has_pending_review": note.pending_suggestion is not None,
                "pending_suggestion": note.pending_suggestion,
                "created_at": note.created_at,
                "updated_at": note.updated_at,
                "deleted_at": note.deleted_at,
                "telegram_msg_id": note.telegram_msg_id,
                "pinned_at": note.pinned_at,
            }
        )
    return result


async def serialize_note(db: AsyncSession, note: Note, user: User) -> dict[str, Any]:
    rows = await serialize_notes(db, [note], user)
    return rows[0]
