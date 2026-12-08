"""Notes CRUD, feed filtering, uploads and reprocessing."""
from __future__ import annotations

import base64
import json
import uuid
from datetime import date as Date
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.providers import audio_config_present, text_config_present
from app.common.dateparse import slugify
from app.common.notes import sync_note_derived
from app.config import get_settings
from app.db.base import get_db
from app.db.models import (
    Attachment,
    AttachmentKind,
    JobStatus,
    LocationSource,
    Note,
    NoteTag,
    ProcessingJob,
    Space,
    SpaceMember,
    SpaceRole,
    Tag,
    TagSource,
    User,
)
from app.schemas.attachments import AttachmentOut
from app.schemas.notes import NoteListOut, NoteOut, NoteTagIn, NoteUpdateIn, ReprocessIn
from app.security.deps import get_current_user, get_note_access, get_space_member
from app.services.ai_settings_service import resolved_settings
from app.services.notes_service import (
    accessible_filter,
    create_note,
    ensure_note_has_content,
    parse_entry_date,
    serialize_note,
    serialize_notes,
    validate_coordinates,
)
from app.services.storage_service import (
    attachment_dto,
    delete_storage_keys,
    save_uploads,
)

router = APIRouter(prefix="/notes", tags=["notes"])

MAX_LIMIT = 50
REPROCESS_TASKS = ("transcribe", "title", "summary", "tags")


def _unsatisfiable(detail: str) -> HTTPException:
    return HTTPException(status_code=422, detail=detail)


def _decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        raw = base64.urlsafe_b64decode(cursor.encode("ascii")).decode("utf-8")
        timestamp, identifier = raw.split("|", 1)
        created_at = datetime.fromisoformat(timestamp)
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        return created_at, uuid.UUID(identifier)
    except (ValueError, TypeError, UnicodeDecodeError, AttributeError):
        raise _unsatisfiable("Invalid cursor") from None


def _encode_cursor(created_at: datetime, identifier: uuid.UUID) -> str:
    raw = f"{created_at.isoformat()}|{identifier}"
    return base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii")


def _parse_payload(raw: str) -> dict[str, Any]:
    try:
        parsed = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        raise _unsatisfiable("payload must be valid JSON") from None
    if not isinstance(parsed, dict):
        raise _unsatisfiable("payload must be a JSON object")
    return parsed


def _ensure_live(note: Note) -> Note:
    """Deleted notes behave like missing notes outside trash/restore routes."""
    if note.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Note not found")
    return note


async def _require_trash_permission(
    db: AsyncSession, user: User, note: Note
) -> None:
    """Restore/permanent-delete is limited to the author or the space owner."""
    if note.space_id is None:
        if note.author_id != user.id:
            raise HTTPException(status_code=404, detail="Note not found")
        return
    member = await get_space_member(db, user, note.space_id)
    if member.role != SpaceRole.owner and note.author_id != user.id:
        raise HTTPException(
            status_code=403,
            detail="Only the author or space owner may modify this note",
        )


def _trash_scope(user: User):
    """Notes the caller may restore: personal, owned spaces, or their own space notes."""
    member_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == user.id
    )
    owner_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == user.id, SpaceMember.role == SpaceRole.owner
    )
    return or_(
        and_(Note.space_id.is_(None), Note.author_id == user.id),
        Note.space_id.in_(owner_spaces),
        and_(Note.author_id == user.id, Note.space_id.in_(member_spaces)),
    )


@router.get("", response_model=NoteListOut)
async def list_notes(
    space_id: uuid.UUID | None = Query(None),
    tag: str | None = Query(None),
    tags: str | None = Query(None),
    q: str | None = Query(None),
    date_value: Date | None = Query(None, alias="date"),
    date_from: Date | None = Query(None),
    date_to: Date | None = Query(None),
    has_audio: bool | None = Query(None),
    has_media: bool | None = Query(None),
    has_pending_review: bool | None = Query(None),
    voice: bool | None = Query(None),
    media: bool | None = Query(None),
    needs_review: bool | None = Query(None),
    pinned: bool | None = Query(None),
    has_location: bool | None = Query(None),
    include_pinned: bool = Query(True),
    cursor: str | None = Query(None),
    limit: int = Query(20, ge=1),
    page: int | None = Query(None, ge=1),
    per_page: int = Query(20),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    limit = min(limit, MAX_LIMIT)
    if per_page not in (10, 20, 25, 50):
        raise _unsatisfiable("per_page must be one of 10, 20, 25 or 50")
    if space_id is not None:
        await get_space_member(db, user, space_id)

    tag_slugs = [slugify(part) for part in (tags or "").split(",") if part.strip()]

    audio_filter = has_audio if has_audio is not None else voice
    media_filter = has_media if has_media is not None else media
    review_filter = (
        has_pending_review if has_pending_review is not None else needs_review
    )

    query = select(Note).where(accessible_filter(user, space_id))
    tag_scope = (
        Tag.space_id == space_id
        if space_id is not None
        else (Tag.owner_user_id == user.id) & Tag.space_id.is_(None)
    )
    if tag:
        tagged = (
            select(NoteTag.note_id)
            .join(Tag, Tag.id == NoteTag.tag_id)
            .where(Tag.slug == tag, tag_scope)
        )
        query = query.where(Note.id.in_(tagged))
    for slug in tag_slugs:
        tagged = (
            select(NoteTag.note_id)
            .join(Tag, Tag.id == NoteTag.tag_id)
            .where(Tag.slug == slug, tag_scope)
        )
        query = query.where(Note.id.in_(tagged))
    if q and q.strip():
        query = query.where(
            Note.search_vector.bool_op("@@")(func.websearch_to_tsquery("english", q.strip()))
        )
    if date_value is not None:
        query = query.where(Note.entry_date == date_value)
    if date_from is not None:
        query = query.where(Note.entry_date >= date_from)
    if date_to is not None:
        query = query.where(Note.entry_date <= date_to)
    if audio_filter is not None:
        audio_exists = select(Attachment.id).where(
            Attachment.note_id == Note.id,
            Attachment.kind == AttachmentKind.audio,
        )
        query = query.where(audio_exists.exists() if audio_filter else ~audio_exists.exists())
    if media_filter is not None:
        media_exists = select(Attachment.id).where(Attachment.note_id == Note.id)
        query = query.where(media_exists.exists() if media_filter else ~media_exists.exists())
    if review_filter is not None:
        query = query.where(
            Note.pending_suggestion.is_not(None)
            if review_filter
            else Note.pending_suggestion.is_(None)
        )
    if pinned is not None:
        query = query.where(
            Note.pinned_at.is_not(None) if pinned else Note.pinned_at.is_(None)
        )
    if has_location is not None:
        query = query.where(
            Note.latitude.is_not(None) if has_location else Note.latitude.is_(None)
        )

    has_filters = bool(
        (q and q.strip())
        or tag
        or tag_slugs
        or date_value is not None
        or date_from is not None
        or date_to is not None
        or audio_filter is not None
        or media_filter is not None
        or review_filter is not None
        or pinned is not None
        or has_location is not None
    )
    pinned_notes: list[Note] = []
    if include_pinned and pinned is None and not has_filters:
        query = query.where(Note.pinned_at.is_(None))
        if cursor is None and (page is None or page == 1):
            pinned_query = (
                select(Note)
                .where(
                    accessible_filter(user, space_id),
                    Note.pinned_at.is_not(None),
                )
                .order_by(Note.pinned_at.desc())
                .limit(3)
            )
            pinned_notes = list((await db.execute(pinned_query)).scalars().all())

    if page is not None:
        total = int(
            await db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
            or 0
        )
        offset = (page - 1) * per_page
        page_rows = list(
            (
                await db.execute(
                    query.order_by(Note.created_at.desc(), Note.id.desc())
                    .offset(offset)
                    .limit(per_page)
                )
            ).scalars().all()
        )
        return {
            "items": await serialize_notes(db, page_rows, user),
            "next_cursor": None,
            "pinned": await serialize_notes(db, pinned_notes, user),
            "page": page,
            "per_page": per_page,
            "total": total,
            "pages": (total + per_page - 1) // per_page if total else 0,
        }

    if cursor:
        created_at, identifier = _decode_cursor(cursor)
        query = query.where(
            or_(
                Note.created_at < created_at,
                and_(Note.created_at == created_at, Note.id < identifier),
            )
        )

    query = query.order_by(Note.created_at.desc(), Note.id.desc()).limit(limit + 1)
    rows = list((await db.execute(query)).scalars().all())
    has_more = len(rows) > limit
    page_rows = rows[:limit]
    items = await serialize_notes(db, page_rows, user)
    pinned = await serialize_notes(db, pinned_notes, user)
    next_cursor = None
    if has_more and page_rows:
        next_cursor = _encode_cursor(page_rows[-1].created_at, page_rows[-1].id)
    return {
        "items": items,
        "next_cursor": next_cursor,
        "pinned": pinned,
        "page": None,
        "per_page": None,
        "total": None,
        "pages": None,
    }


@router.post("", response_model=NoteOut, status_code=201)
async def create_note_endpoint(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    content_type = request.headers.get("content-type", "")
    uploads: list = []
    if "multipart/form-data" in content_type or "application/x-www-form-urlencoded" in content_type:
        form = await request.form()
        raw = form.get("payload")
        if raw is None:
            raise _unsatisfiable("payload form field is required")
        for _, value in form.multi_items():
            if hasattr(value, "filename") and hasattr(value, "read"):
                uploads.append(value)
        max_files = get_settings().max_files_per_note
        if len(uploads) > max_files:
            raise _unsatisfiable(f"A note can have at most {max_files} files")
        data = _parse_payload(str(raw))
    else:
        try:
            parsed = await request.json()
        except (json.JSONDecodeError, UnicodeDecodeError, ValueError):
            raise _unsatisfiable("payload must be valid JSON") from None
        if not isinstance(parsed, dict):
            raise _unsatisfiable("payload must be a JSON object")
        data = parsed
    note = await create_note(db, user, data, uploads=uploads)
    return await serialize_note(db, note, user)


@router.get("/trash", response_model=NoteListOut)
async def list_trash(
    space_id: uuid.UUID | None = Query(None),
    limit: int = Query(20, ge=1),
    page: int | None = Query(None, ge=1),
    per_page: int = Query(20, ge=1, le=MAX_LIMIT),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    limit = min(limit, MAX_LIMIT)
    if space_id is not None:
        await get_space_member(db, user, space_id)
        scope = and_(Note.space_id == space_id, _trash_scope(user))
    else:
        scope = _trash_scope(user)

    base = select(Note).where(scope, Note.deleted_at.is_not(None))
    order = (Note.deleted_at.desc(), Note.id.desc())
    if page is not None:
        total = int(
            await db.scalar(
                select(func.count()).select_from(base.order_by(None).subquery())
            )
            or 0
        )
        offset = (page - 1) * per_page
        rows = list(
            (
                await db.execute(base.order_by(*order).offset(offset).limit(per_page))
            ).scalars().all()
        )
        return {
            "items": await serialize_notes(db, rows, user),
            "next_cursor": None,
            "pinned": [],
            "page": page,
            "per_page": per_page,
            "total": total,
            "pages": (total + per_page - 1) // per_page if total else 0,
        }

    rows = list(
        (await db.execute(base.order_by(*order).limit(limit))).scalars().all()
    )
    return {
        "items": await serialize_notes(db, rows, user),
        "next_cursor": None,
        "pinned": [],
        "page": None,
        "per_page": None,
        "total": None,
        "pages": None,
    }


@router.get("/{note_id}", response_model=NoteOut)
async def get_note(
    note_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    note = _ensure_live(await get_note_access(db, user, note_id, "read"))
    return await serialize_note(db, note, user)


@router.patch("/{note_id}", response_model=NoteOut)
async def update_note(
    note_id: uuid.UUID,
    payload: NoteUpdateIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    note = _ensure_live(await get_note_access(db, user, note_id, "write"))
    fields = payload.model_fields_set
    if "body" in fields:
        await db.refresh(note, attribute_names=["date_refs"])

    if "title" in fields:
        title = payload.title
        note.title = title.strip()[:200] if title and title.strip() else None
    if "body" in fields:
        note.body = payload.body or ""
    if "summary" in fields:
        note.summary = payload.summary if payload.summary not in (None, "") else None
    if "transcript_text" in fields:
        transcript = payload.transcript_text
        note.transcript_text = (
            transcript.strip() if transcript and transcript.strip() else None
        )
        audio_rows = await db.execute(
            select(Attachment).where(
                Attachment.note_id == note.id,
                Attachment.kind == AttachmentKind.audio,
            )
        )
        audio_attachments = list(audio_rows.scalars().all())
        if len(audio_attachments) == 1:
            audio_attachments[0].transcript = note.transcript_text
    if "entry_date" in fields:
        parsed = parse_entry_date(payload.entry_date)
        if parsed is None:
            raise _unsatisfiable("entry_date is required when provided")
        note.entry_date = parsed

    location_keys = {"location_name", "latitude", "longitude", "location_source"}
    if location_keys & fields:
        latitude = payload.latitude if "latitude" in fields else note.latitude
        longitude = payload.longitude if "longitude" in fields else note.longitude
        location_name = (
            payload.location_name if "location_name" in fields else note.location_name
        )
        latitude, longitude = validate_coordinates(latitude, longitude)
        if "location_source" in fields and payload.location_source not in (None, ""):
            try:
                source = LocationSource(str(payload.location_source))
            except ValueError:
                raise _unsatisfiable("Invalid location_source") from None
        elif latitude is None and location_name is None:
            source = LocationSource.none
        else:
            source = LocationSource.manual
        if source == LocationSource.none:
            note.latitude = None
            note.longitude = None
            note.location_name = None
            note.location_source = LocationSource.none
        else:
            note.latitude = latitude
            note.longitude = longitude
            note.location_name = (
                str(location_name) if location_name not in (None, "") else None
            )
            note.location_source = source

    content_fields = {"body", "title", "summary", "transcript_text"}
    if location_keys & fields or content_fields & fields:
        attachment_count = await db.scalar(
            select(func.count(Attachment.id)).where(Attachment.note_id == note.id)
        )
        ensure_note_has_content(
            body=note.body,
            title=note.title,
            summary=note.summary,
            transcript_text=note.transcript_text,
            attachment_count=int(attachment_count or 0),
            location_name=note.location_name,
            latitude=note.latitude,
            longitude=note.longitude,
        )

    if "pinned" in fields:
        if payload.pinned:
            if note.space_id is not None:
                await db.execute(
                    select(Space.id)
                    .where(Space.id == note.space_id)
                    .with_for_update()
                )
            else:
                await db.execute(
                    select(User.id).where(User.id == user.id).with_for_update()
                )
            pinned_count = await db.scalar(
                select(func.count(Note.id)).where(
                    accessible_filter(user, note.space_id),
                    Note.pinned_at.is_not(None),
                    Note.id != note.id,
                )
            )
            if int(pinned_count or 0) >= 3:
                raise HTTPException(
                    status_code=409, detail="You can pin at most 3 notes"
                )
            note.pinned_at = datetime.now(timezone.utc)
        else:
            note.pinned_at = None

    if "body" in fields:
        await sync_note_derived(db, note, user.timezone or "UTC")

    await db.commit()
    await db.refresh(note)
    return await serialize_note(db, note, user)


@router.delete("/{note_id}")
async def delete_note(
    note_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    note = await get_note_access(db, user, note_id, "delete")
    if note.deleted_at is None:
        note.deleted_at = datetime.now(timezone.utc)
        note.pinned_at = None
        await db.commit()
        await db.refresh(note)
    deleted_at = note.deleted_at
    restore_url = f"/api/v1/notes/{note.id}/restore"
    permanent_url = f"/api/v1/notes/{note.id}/permanent"
    return {
        "ok": True,
        "id": str(note.id),
        "note_id": str(note.id),
        "deleted": True,
        "deleted_at": deleted_at.isoformat() if deleted_at else None,
        "restore_url": restore_url,
        "permanent_delete_url": permanent_url,
        "undo": {
            "restore_url": restore_url,
            "permanent_delete_url": permanent_url,
        },
    }


@router.post("/{note_id}/restore", response_model=NoteOut)
async def restore_note(
    note_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    note = await get_note_access(db, user, note_id, "read")
    await _require_trash_permission(db, user, note)
    if note.deleted_at is not None:
        note.deleted_at = None
        await db.commit()
        await db.refresh(note)
    return await serialize_note(db, note, user)


@router.delete("/{note_id}/permanent")
async def permanently_delete_note(
    note_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    note = await get_note_access(db, user, note_id, "read")
    await _require_trash_permission(db, user, note)
    rows = await db.execute(select(Attachment).where(Attachment.note_id == note.id))
    keys: list[str] = []
    for attachment in rows.scalars().all():
        keys.append(attachment.storage_key)
        if attachment.thumb_storage_key:
            keys.append(attachment.thumb_storage_key)
    await db.execute(delete(Note).where(Note.id == note.id))
    await db.commit()
    await delete_storage_keys(keys)
    return {"ok": True, "id": str(note_id)}


@router.post("/{note_id}/reprocess", response_model=NoteOut)
async def reprocess_note(
    note_id: uuid.UUID,
    payload: ReprocessIn | None = None,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    tasks = None if payload is None else payload.tasks
    if tasks is not None:
        unknown = [task for task in tasks if task not in REPROCESS_TASKS]
        if unknown:
            raise _unsatisfiable(f"Unknown reprocess task(s): {', '.join(unknown)}")
    note = _ensure_live(await get_note_access(db, user, note_id, "write"))
    author = await db.get(User, note.author_id)
    resolved = resolved_settings(author) if author is not None else {}
    if tasks is None:
        needs_audio = bool(resolved.get("auto_transcribe"))
        needs_text = any(
            resolved.get(flag) for flag in ("auto_title", "auto_summary", "auto_tags")
        )
    else:
        needs_audio = "transcribe" in tasks
        needs_text = any(task in tasks for task in ("title", "summary", "tags"))
    if not (
        (needs_text and text_config_present(resolved))
        or (needs_audio and audio_config_present(resolved))
    ):
        raise HTTPException(
            status_code=400,
            detail="No AI provider is configured. Configure one in Settings → AI Providers first.",
        )
    await db.execute(
        delete(ProcessingJob).where(
            ProcessingJob.note_id == note.id,
            ProcessingJob.status == JobStatus.queued,
        )
    )
    audio_rows = await db.execute(
        select(Attachment.id).where(
            Attachment.note_id == note.id,
            Attachment.kind == AttachmentKind.audio,
        )
    )
    audio_ids = list(audio_rows.scalars().all())
    from app.services.job_service import enqueue_jobs_for_note

    await enqueue_jobs_for_note(
        db,
        note,
        ai_settings=resolved,
        audio_attachment_ids=audio_ids or None,
        tasks=tasks,
    )
    await db.commit()
    await db.refresh(note)
    return await serialize_note(db, note, user)


@router.post("/{note_id}/tags", response_model=NoteOut)
async def add_note_tag(
    note_id: uuid.UUID,
    payload: NoteTagIn,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    note = _ensure_live(await get_note_access(db, user, note_id, "write"))
    tag: Tag | None = None
    if payload.tag_id is not None:
        tag = await db.get(Tag, payload.tag_id)
        if tag is None:
            raise HTTPException(status_code=404, detail="Tag not found")
        in_scope = (
            tag.space_id == note.space_id and tag.owner_user_id is None
            if note.space_id is not None
            else tag.space_id is None and tag.owner_user_id == note.author_id
        )
        if not in_scope:
            raise HTTPException(status_code=404, detail="Tag not found")
    else:
        cleaned = (payload.name or "").strip().lstrip("#")[:120]
        if not cleaned:
            raise _unsatisfiable("name or tag_id is required")
        slug = slugify(cleaned)
        query = select(Tag).where(Tag.slug == slug)
        if note.space_id is not None:
            query = query.where(Tag.space_id == note.space_id)
        else:
            query = query.where(Tag.owner_user_id == note.author_id, Tag.space_id.is_(None))
        tag = (await db.execute(query)).scalar_one_or_none()
        if tag is None:
            color = (payload.color or "").strip()[:32] or None
            await db.execute(
                pg_insert(Tag)
                .values(
                    owner_user_id=None if note.space_id else note.author_id,
                    space_id=note.space_id,
                    name=cleaned,
                    slug=slug,
                    color=color,
                )
                .on_conflict_do_nothing()
            )
            tag = (await db.execute(query)).scalar_one()

    await db.execute(
        pg_insert(NoteTag)
        .values(note_id=note.id, tag_id=tag.id, source=TagSource.manual)
        .on_conflict_do_nothing()
    )
    await db.commit()
    await db.refresh(note)
    return await serialize_note(db, note, user)


@router.delete("/{note_id}/tags/{tag_id}", response_model=NoteOut)
async def remove_note_tag(
    note_id: uuid.UUID,
    tag_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    note = _ensure_live(await get_note_access(db, user, note_id, "write"))
    await db.execute(
        delete(NoteTag).where(NoteTag.note_id == note.id, NoteTag.tag_id == tag_id)
    )
    await db.commit()
    await db.refresh(note)
    return await serialize_note(db, note, user)


@router.post("/{note_id}/attachments", response_model=list[AttachmentOut])
async def add_attachments(
    note_id: uuid.UUID,
    files: list[UploadFile] = File(...),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> list[dict[str, Any]]:
    note = _ensure_live(await get_note_access(db, user, note_id, "write"))
    incoming = list(files or [])
    max_files = get_settings().max_files_per_note
    if len(incoming) > max_files:
        raise _unsatisfiable(f"A note can have at most {max_files} files")
    saved: list[Attachment] = []
    try:
        saved = await save_uploads(db, user, note.id, incoming)
        audio_ids = [item.id for item in saved if item.kind == AttachmentKind.audio]
        from app.services.job_service import enqueue_jobs_for_note

        if audio_ids:
            await enqueue_jobs_for_note(db, note, audio_attachment_ids=audio_ids)
        await db.commit()
    except Exception:
        await db.rollback()
        keys = [item.storage_key for item in saved]
        keys.extend(item.thumb_storage_key for item in saved if item.thumb_storage_key)
        await delete_storage_keys(keys)
        raise
    return [attachment_dto(item) for item in saved]
