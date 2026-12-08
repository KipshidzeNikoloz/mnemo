"""Personal/space data export."""

from __future__ import annotations

import asyncio
import base64
import json
import tempfile
import uuid
import zipfile
from datetime import UTC, date, datetime, time
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import (
    Attachment,
    Comment,
    Note,
    NoteDateRef,
    NoteTag,
    Space,
    Tag,
    User,
)
from app.security.deps import get_space_member
from app.services.import_service import _safe_filename, import_payload
from app.services.notes_service import accessible_filter
from app.services.storage_service import EXTENSION_MIME, attachment_path

EXPORT_VERSION = 1
EXPORT_FORMAT = "journal-export"
MAX_INLINE_BYTES = 50 * 1024 * 1024

__all__ = ["export_json", "export_markdown", "export_zip", "import_payload"]


def _jsonable(value: Any) -> Any:
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if hasattr(value, "value"):
        return value.value
    return value


def _suffix_for(attachment: Attachment) -> str:
    mapped = next(
        (ext for ext, mime in EXTENSION_MIME.items() if mime == attachment.mime_type),
        None,
    )
    return mapped or Path(_safe_filename(attachment.original_filename)).suffix or ".bin"


def _archive_name(attachment: Attachment) -> str:
    original = _safe_filename(attachment.original_filename, "attachment")
    stem = Path(original).stem or "attachment"
    return f"media/{attachment.id}_{stem[:120]}{_suffix_for(attachment)}"


async def _read_attachment(attachment: Attachment) -> bytes | None:
    """Read one file, returning None when it is missing or over the upload limit."""
    limit = get_settings().max_upload_bytes
    try:
        path = attachment_path(attachment.storage_key)
        if not path.is_file():
            return None
        if path.stat().st_size > limit:
            return None
        return await asyncio.to_thread(path.read_bytes)
    except (HTTPException, OSError):
        return None


async def _scope_notes(db: AsyncSession, user: User, space_id: uuid.UUID | None) -> list[Note]:
    if space_id is not None:
        await get_space_member(db, user, space_id)
    query = (
        select(Note)
        .where(accessible_filter(user, space_id))
        .order_by(Note.entry_date, Note.created_at, Note.id)
    )
    return list((await db.execute(query)).scalars().all())


async def _export_notes(
    db: AsyncSession, user: User, space_id: uuid.UUID | None, mode: str
) -> tuple[dict[str, Any], list[tuple[Attachment, str]]]:
    """Build the transport-neutral export document and the media to archive.

    ``mode`` is ``base64`` (inline JSON), ``archive`` (ZIP media paths) or
    ``metadata`` (Markdown attachment references only).
    """
    notes = await _scope_notes(db, user, space_id)
    space = await db.get(Space, space_id) if space_id is not None else None
    ids = [note.id for note in notes]

    tags_by_note: dict[uuid.UUID, list[dict[str, Any]]] = {note_id: [] for note_id in ids}
    comments_by_note: dict[uuid.UUID, list[dict[str, Any]]] = {note_id: [] for note_id in ids}
    refs_by_note: dict[uuid.UUID, list[dict[str, Any]]] = {note_id: [] for note_id in ids}
    attachments_by_note: dict[uuid.UUID, list[Attachment]] = {note_id: [] for note_id in ids}

    if ids:
        tag_rows = await db.execute(
            select(NoteTag.note_id, NoteTag.source, Tag)
            .join(Tag, Tag.id == NoteTag.tag_id)
            .where(NoteTag.note_id.in_(ids))
            .order_by(Tag.name)
        )
        for note_id, source, tag in tag_rows.all():
            tags_by_note[note_id].append(
                {
                    "name": tag.name,
                    "slug": tag.slug,
                    "color": tag.color,
                    "source": _jsonable(source),
                }
            )

        comment_rows = await db.execute(
            select(Comment, User)
            .join(User, User.id == Comment.author_id)
            .where(Comment.note_id.in_(ids))
            .order_by(Comment.created_at)
        )
        for comment, author in comment_rows.all():
            comments_by_note[comment.note_id].append(
                {
                    "body": comment.body,
                    "author": {
                        "username": author.username,
                        "display_name": author.display_name,
                    },
                    "created_at": _jsonable(comment.created_at),
                }
            )

        ref_rows = await db.execute(
            select(NoteDateRef)
            .where(NoteDateRef.note_id.in_(ids))
            .order_by(NoteDateRef.target_date, NoteDateRef.created_at)
        )
        for ref in ref_rows.scalars().all():
            refs_by_note[ref.note_id].append(
                {
                    "target_date": _jsonable(ref.target_date),
                    "target_time": _jsonable(ref.target_time),
                    "label": ref.label,
                    "raw_expression": ref.raw_expression,
                }
            )

        attachment_rows = await db.execute(
            select(Attachment).where(Attachment.note_id.in_(ids)).order_by(Attachment.created_at)
        )
        for attachment in attachment_rows.scalars().all():
            attachments_by_note[attachment.note_id].append(attachment)

    authors = {}
    author_ids = {note.author_id for note in notes}
    if author_ids:
        author_rows = await db.execute(select(User).where(User.id.in_(author_ids)))
        authors = {author.id: author for author in author_rows.scalars().all()}

    inline_budget = MAX_INLINE_BYTES
    archive_media: list[tuple[Attachment, str]] = []
    exported_notes: list[dict[str, Any]] = []
    for note in notes:
        author = authors.get(note.author_id)
        exported_attachments: list[dict[str, Any]] = []
        for attachment in attachments_by_note.get(note.id, []):
            item: dict[str, Any] = {
                "filename": attachment.original_filename,
                "mime_type": attachment.mime_type,
                "kind": _jsonable(attachment.kind),
                "size_bytes": attachment.size_bytes,
                "duration_seconds": attachment.duration_seconds,
                "transcript": attachment.transcript,
            }
            if mode == "base64":
                data = await _read_attachment(attachment)
                if data is not None and inline_budget >= len(data):
                    item["content_base64"] = base64.b64encode(data).decode("ascii")
                    item["content_included"] = True
                    inline_budget -= len(data)
                else:
                    item["content_included"] = False
            elif mode == "archive":
                archive_path = _archive_name(attachment)
                try:
                    exists = attachment_path(attachment.storage_key).is_file()
                except HTTPException:
                    exists = False
                item["archive_path"] = archive_path
                item["content_included"] = exists
                if exists:
                    archive_media.append((attachment, archive_path))
            else:
                item["content_included"] = False
            exported_attachments.append(item)

        exported_notes.append(
            {
                "id": str(note.id),
                "title": note.title,
                "body": note.body,
                "summary": note.summary,
                "transcript_text": note.transcript_text,
                "entry_date": _jsonable(note.entry_date),
                "location_name": note.location_name,
                "latitude": note.latitude,
                "longitude": note.longitude,
                "location_source": _jsonable(note.location_source),
                "source": _jsonable(note.source),
                "created_at": _jsonable(note.created_at),
                "updated_at": _jsonable(note.updated_at),
                "pinned_at": _jsonable(note.pinned_at),
                "author": (
                    {
                        "username": author.username,
                        "display_name": author.display_name,
                    }
                    if author
                    else None
                ),
                "tags": tags_by_note.get(note.id, []),
                "comments": comments_by_note.get(note.id, []),
                "date_refs": refs_by_note.get(note.id, []),
                "attachments": exported_attachments,
            }
        )

    document = {
        "format": EXPORT_FORMAT,
        "version": EXPORT_VERSION,
        "exported_at": datetime.now(UTC).isoformat(),
        "scope": {
            "personal": space_id is None,
            "space_id": str(space_id) if space_id is not None else None,
            "space_name": space.name if space is not None else None,
            "space_slug": space.slug if space is not None else None,
        },
        "notes": exported_notes,
    }
    return document, archive_media


def _write_zip(path: Path, document: dict[str, Any], media: list[tuple[Path, str]]) -> None:
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("data.json", json.dumps(document, ensure_ascii=False, indent=2))
        for source, archive_path in media:
            archive.write(source, archive_path)


async def export_json(db: AsyncSession, user: User, space_id: uuid.UUID | None) -> dict[str, Any]:
    document, _media = await _export_notes(db, user, space_id, "base64")
    return document


async def export_markdown(db: AsyncSession, user: User, space_id: uuid.UUID | None) -> str:
    document, _media = await _export_notes(db, user, space_id, "metadata")
    lines = ["# Journal export", ""]
    scope = document["scope"]
    if scope["personal"]:
        lines.append("Scope: Personal journal")
    else:
        lines.append(f"Scope: {scope.get('space_name') or 'Space'}")
    lines.extend([f"Exported: {document['exported_at']}", ""])
    for note in document["notes"]:
        metadata = {
            "title": note["title"],
            "entry_date": note["entry_date"],
            "summary": note["summary"],
            "transcript_text": note["transcript_text"],
            "location_name": note["location_name"],
            "latitude": note["latitude"],
            "longitude": note["longitude"],
            "tags": [tag["name"] for tag in note["tags"]],
            "comments": [comment["body"] for comment in note["comments"]],
            "date_refs": note["date_refs"],
            "attachments": [
                {
                    "filename": attachment["filename"],
                    "mime_type": attachment["mime_type"],
                    "kind": attachment["kind"],
                }
                for attachment in note["attachments"]
            ],
        }
        marker = json.dumps(metadata, ensure_ascii=False, separators=(",", ":"))
        lines.append(f"<!-- journal-note {marker} -->")
        lines.append(f"## {note['title'] or 'Untitled'}")
        lines.append("")
        if note["body"]:
            lines.append(note["body"])
            lines.append("")
        lines.append("---")
        lines.append("")
    return "\n".join(lines)


async def export_zip(db: AsyncSession, user: User, space_id: uuid.UUID | None) -> tuple[Path, str]:
    document, media = await _export_notes(db, user, space_id, "archive")
    sources: list[tuple[Path, str]] = []
    for attachment, archive_path in media:
        try:
            path = attachment_path(attachment.storage_key)
        except HTTPException:
            continue
        if path.is_file():
            sources.append((path, archive_path))

    handle = tempfile.NamedTemporaryFile(delete=False, suffix=".zip")
    path = Path(handle.name)
    handle.close()
    try:
        await asyncio.to_thread(_write_zip, path, document, sources)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    timestamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    return path, f"journal-export-{timestamp}.zip"
