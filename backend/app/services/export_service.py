"""Personal/space data export and safe import of JSON, Markdown and ZIP archives."""
from __future__ import annotations

import asyncio
import base64
import binascii
import io
import json
import re
import tempfile
import uuid
import zipfile
from dataclasses import dataclass
from datetime import date, datetime, time, timezone
from pathlib import Path, PurePosixPath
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
    NoteSource,
    Space,
    SpaceRole,
    Tag,
    User,
)
from app.security.deps import get_space_member
from app.services.notes_service import accessible_filter, create_note, parse_entry_date
from app.services.storage_service import attachment_path, delete_storage_keys

EXPORT_VERSION = 1
EXPORT_FORMAT = "journal-export"

MAX_IMPORT_NOTES = 500
MAX_IMPORT_ATTACHMENTS = 1000
MAX_ARCHIVE_UNCOMPRESSED = 200 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 5000
MAX_INLINE_BYTES = 50 * 1024 * 1024
MAX_COMMENT_CHARS = 20_000

NOTE_MARKER_RE = re.compile(
    r"<!--\s*journal-note\s+(\{.*?\})\s*-->", re.DOTALL
)
MIME_SUFFIXES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/markdown": ".md",
    "text/csv": ".csv",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "audio/webm": ".webm",
    "audio/mp4": ".m4a",
    "audio/ogg": ".ogg",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
}


def _http(status_code: int, detail: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail=detail)


def _jsonable(value: Any) -> Any:
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if hasattr(value, "value"):
        return value.value
    return value


def _safe_filename(value: Any, fallback: str = "attachment") -> str:
    raw = value if isinstance(value, str) and value.strip() else fallback
    name = raw.replace("\\", "/").split("/")[-1].strip()
    name = "".join(ch for ch in name if ch.isprintable() and ch not in {":", "*", "?", '"', "<", ">", "|"})
    return (name or fallback)[:180]


def _suffix_for(attachment: Attachment) -> str:
    return (
        MIME_SUFFIXES.get(attachment.mime_type)
        or Path(_safe_filename(attachment.original_filename)).suffix
        or ".bin"
    )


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


async def _scope_notes(
    db: AsyncSession, user: User, space_id: uuid.UUID | None
) -> list[Note]:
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
            select(Attachment)
            .where(Attachment.note_id.in_(ids))
            .order_by(Attachment.created_at)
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
        "exported_at": datetime.now(timezone.utc).isoformat(),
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
        archive.writestr(
            "data.json", json.dumps(document, ensure_ascii=False, indent=2)
        )
        for source, archive_path in media:
            archive.write(source, archive_path)


async def export_json(
    db: AsyncSession, user: User, space_id: uuid.UUID | None
) -> dict[str, Any]:
    document, _media = await _export_notes(db, user, space_id, "base64")
    return document


async def export_markdown(
    db: AsyncSession, user: User, space_id: uuid.UUID | None
) -> str:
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
        lines.append(
            f"<!-- journal-note {json.dumps(metadata, ensure_ascii=False, separators=(',', ':'))} -->"
        )
        lines.append(f"## {note['title'] or 'Untitled'}")
        lines.append("")
        if note["body"]:
            lines.append(note["body"])
            lines.append("")
        lines.append("---")
        lines.append("")
    return "\n".join(lines)


async def export_zip(
    db: AsyncSession, user: User, space_id: uuid.UUID | None
) -> tuple[Path, str]:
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
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return path, f"journal-export-{timestamp}.zip"


# ---------------------------------------------------------------- import side


class _BlobUpload:
    """Minimal UploadFile-compatible wrapper around in-memory media."""

    def __init__(self, filename: str, content_type: str, data: bytes) -> None:
        self.filename = filename
        self.content_type = content_type
        self._buffer = io.BytesIO(data)

    async def read(self, size: int = -1) -> bytes:
        return self._buffer.read(size)


@dataclass
class _ImportMedia:
    filename: str
    content_type: str
    data: bytes


def _decode_base64(value: Any) -> bytes:
    if not isinstance(value, str) or not value.strip():
        raise _http(422, "attachment content_base64 must be a non-empty string")
    try:
        data = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise _http(422, "attachment content_base64 is invalid") from None
    if len(data) > get_settings().max_upload_bytes:
        raise _http(413, "attachment exceeds the upload size limit")
    return data


def _safe_member_name(name: str) -> str:
    normalized = name.replace("\\", "/")
    if "\x00" in normalized:
        raise _http(422, "Invalid archive member name")
    pure = PurePosixPath(normalized)
    if pure.is_absolute() or ".." in pure.parts or any(part == "" for part in pure.parts):
        raise _http(422, "Invalid archive member name")
    return pure.as_posix()


def _zip_media_entry(info: zipfile.ZipInfo, data: bytes) -> _ImportMedia:
    safe = _safe_member_name(info.filename)
    filename = _safe_filename(PurePosixPath(safe).name, "attachment")
    suffix = Path(filename).suffix.lower()
    guessed = MIME_SUFFIXES
    mime = next((value for value, ext in guessed.items() if ext == suffix), "")
    return _ImportMedia(
        filename=filename,
        content_type=mime or "application/octet-stream",
        data=data,
    )


def _parse_zip(data: bytes) -> tuple[list[dict[str, Any]], dict[str, _ImportMedia]]:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise _http(422, "Uploaded ZIP archive is invalid") from None
    with archive:
        infos = archive.infolist()
        if len(infos) > MAX_ARCHIVE_ENTRIES:
            raise _http(413, "ZIP archive contains too many entries")
        total = 0
        for info in infos:
            if info.flag_bits & 0x1:
                raise _http(422, "Encrypted ZIP archives are not supported")
            total += info.file_size
            if total > MAX_ARCHIVE_UNCOMPRESSED:
                raise _http(413, "ZIP archive expands beyond the import limit")
        data_info = next(
            (
                info
                for info in infos
                if not info.is_dir()
                and PurePosixPath(info.filename.replace("\\", "/")).name == "data.json"
            ),
            None,
        )
        if data_info is None:
            raise _http(422, "ZIP archive must contain data.json")
        try:
            raw_json = archive.read(data_info)
        except (zipfile.BadZipFile, RuntimeError, OSError):
            raise _http(422, "Could not read data.json from the ZIP archive") from None
        try:
            document = json.loads(raw_json.decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise _http(422, "data.json is not valid UTF-8 JSON") from None

        media: dict[str, _ImportMedia] = {}
        for info in infos:
            if info.is_dir():
                continue
            safe = _safe_member_name(info.filename)
            if safe == _safe_member_name(data_info.filename):
                continue
            try:
                member_data = archive.read(info)
            except (zipfile.BadZipFile, RuntimeError, OSError):
                raise _http(422, "Could not read media from the ZIP archive") from None
            if len(member_data) > get_settings().max_upload_bytes:
                raise _http(413, "An attachment in the archive exceeds the upload limit")
            entry = _zip_media_entry(info, member_data)
            media[safe] = entry
            media.setdefault(PurePosixPath(safe).name, entry)
    return _notes_from_document(document), media


def _notes_from_document(document: Any) -> list[dict[str, Any]]:
    if isinstance(document, dict) and isinstance(document.get("notes"), list):
        notes = document["notes"]
    elif isinstance(document, list):
        notes = document
    elif isinstance(document, dict) and any(
        key in document for key in ("title", "body", "summary", "transcript_text")
    ):
        notes = [document]
    else:
        raise _http(422, "Import payload must contain a notes list")
    if not notes:
        raise _http(422, "Import payload contains no notes")
    if len(notes) > MAX_IMPORT_NOTES:
        raise _http(413, "Import contains too many notes")
    for note in notes:
        if not isinstance(note, dict):
            raise _http(422, "Every imported note must be a JSON object")
    return notes


def _markdown_metadata(line: str) -> tuple[str, str]:
    key, _, value = line.partition(":")
    return key.strip().lower(), value.strip()


def _notes_from_markdown(text: str) -> list[dict[str, Any]]:
    matches = list(NOTE_MARKER_RE.finditer(text))
    notes: list[dict[str, Any]] = []
    if matches:
        for index, match in enumerate(matches):
            try:
                metadata = json.loads(match.group(1))
            except json.JSONDecodeError:
                raise _http(422, "Markdown note metadata is invalid") from None
            if not isinstance(metadata, dict):
                raise _http(422, "Markdown note metadata must be an object")
            end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
            body = text[match.end():end].strip()
            body_lines = body.splitlines()
            if body_lines and (
                body_lines[0].startswith("## ")
                or body_lines[0].startswith("# ")
            ):
                body = "\n".join(body_lines[1:]).strip()
            if body.endswith("---"):
                body = body[:-3].rstrip()
            note = dict(metadata)
            note["body"] = body
            notes.append(note)
        return notes

    stripped = text.strip()
    if not stripped:
        raise _http(422, "Uploaded Markdown file is empty")
    metadata: dict[str, Any] = {}
    body = text
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            for line in text[3:end].splitlines():
                key, value = _markdown_metadata(line)
                if key in {"title", "date", "entry_date", "tags"}:
                    metadata[key] = value
            body = text[end + 4:].lstrip("\n")
    title = None
    lines = body.splitlines()
    if lines and lines[0].lstrip().startswith("# "):
        title = lines[0].lstrip()[2:].strip()
        body = "\n".join(lines[1:]).lstrip("\n")
    if metadata.get("tags"):
        tags = metadata["tags"].strip("[]")
        metadata["tags"] = [tag.strip().strip("'\"") for tag in tags.split(",") if tag.strip()]
    note = {
        "title": title or metadata.get("title"),
        "body": body.strip(),
        "entry_date": metadata.get("entry_date") or metadata.get("date"),
        "tags": metadata.get("tags") or [],
    }
    return [note]


def _guess_import_format(filename: str | None, data: bytes) -> str:
    suffix = Path(_safe_filename(filename, "")).suffix.lower()
    if suffix == ".zip" or data[:2] == b"PK":
        return "zip"
    if suffix in {".json"} or data.lstrip()[:1] in {b"{", b"["}:
        return "json"
    if suffix in {".md", ".markdown"} or data.lstrip()[:1] in {b"#", b"-", b"<"}:
        return "markdown"
    raise _http(422, "Unsupported import format; expected JSON, Markdown or ZIP")


def _attachment_from_metadata(
    value: Any, media: dict[str, _ImportMedia]
) -> _BlobUpload | None:
    if not isinstance(value, dict):
        raise _http(422, "Attachment entries must be objects")
    filename = _safe_filename(value.get("filename"), "attachment")
    content_type = value.get("mime_type")
    content_type = str(content_type) if content_type else "application/octet-stream"
    data: bytes | None = None
    if value.get("content_base64") is not None:
        data = _decode_base64(value.get("content_base64"))
    else:
        archive_path = value.get("archive_path")
        if isinstance(archive_path, str):
            try:
                safe = _safe_member_name(archive_path)
            except HTTPException:
                raise _http(422, "Attachment archive path is invalid") from None
            entry = media.get(safe) or media.get(PurePosixPath(safe).name)
        elif isinstance(value.get("filename"), str) and media:
            candidate = _safe_filename(value.get("filename"))
            entry = media.get(f"media/{candidate}") or media.get(candidate)
        else:
            entry = None
        if entry is not None:
            data = entry.data
            if not value.get("filename"):
                filename = entry.filename or filename
            content_type = str(value.get("mime_type") or entry.content_type)
        elif value.get("content_included") is True:
            raise _http(422, "Attachment is missing from the archive")
        else:
            data = None
    if data is None:
        if value.get("storage_key") is not None or value.get("id") is not None:
            raise _http(
                422,
                "Attachments must use inline content or an archive path; "
                "storage references are not portable",
            )
        return None
    if len(data) > get_settings().max_upload_bytes:
        raise _http(413, "Attachment exceeds the upload size limit")
    return _BlobUpload(filename, content_type, data)


def _tag_names(value: Any) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, (list, tuple)):
        raise _http(422, "tags must be a list")
    names: list[str] = []
    for item in value:
        if isinstance(item, str):
            name = item
        elif isinstance(item, dict):
            name = item.get("name") or item.get("slug")
        else:
            name = None
        if isinstance(name, str) and name.strip():
            names.append(name.strip().lstrip("#")[:120])
    return names


def _comment_bodies(value: Any) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, (list, tuple)):
        raise _http(422, "comments must be a list")
    bodies: list[str] = []
    for item in value:
        if isinstance(item, str):
            body = item
        elif isinstance(item, dict):
            body = item.get("body") or item.get("text") or item.get("content")
        else:
            body = None
        if isinstance(body, str) and body.strip():
            bodies.append(body.strip()[:MAX_COMMENT_CHARS])
    return bodies


def _coerce_uuid(value: Any, field: str) -> uuid.UUID | None:
    if value is None or value == "":
        return None
    if isinstance(value, uuid.UUID):
        return value
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        raise _http(422, f"Invalid {field}") from None


async def _validate_import_ids(
    db: AsyncSession,
    user: User,
    item: dict[str, Any],
    target_space_id: uuid.UUID | None,
) -> None:
    """Reject foreign tenant identifiers; never reuse a supplied primary key."""
    supplied_space = _coerce_uuid(item.get("space_id"), "space_id")
    if supplied_space is not None and supplied_space != target_space_id:
        raise _http(422, "Note space_id does not match the import target")

    supplied_author = _coerce_uuid(item.get("author_id"), "author_id")
    if supplied_author is not None and supplied_author != user.id:
        raise _http(422, "Note author_id belongs to another user")

    supplied_id = _coerce_uuid(item.get("id"), "id")
    if supplied_id is None:
        return
    existing = await db.get(Note, supplied_id)
    if existing is None:
        return
    if existing.space_id is None:
        accessible = existing.author_id == user.id
    else:
        try:
            await get_space_member(db, user, existing.space_id)
            accessible = True
        except HTTPException:
            accessible = False
    if not accessible:
        raise _http(422, "Note id belongs to another tenant")


async def _normalize_import_note(
    db: AsyncSession,
    user: User,
    item: dict[str, Any],
    target_space_id: uuid.UUID | None,
    media: dict[str, _ImportMedia],
) -> tuple[dict[str, Any], list[_BlobUpload]]:
    await _validate_import_ids(db, user, item, target_space_id)

    uploads: list[_BlobUpload] = []
    attachments = item.get("attachments") or []
    if not isinstance(attachments, (list, tuple)):
        raise _http(422, "attachments must be a list")
    for entry in attachments:
        upload = _attachment_from_metadata(entry, media)
        if upload is not None:
            uploads.append(upload)
    if len(uploads) > get_settings().max_files_per_note:
        raise _http(422, f"A note can have at most {get_settings().max_files_per_note} files")

    payload = {
        "title": item.get("title"),
        "body": item.get("body") if item.get("body") is not None else "",
        "summary": item.get("summary"),
        "transcript_text": item.get("transcript_text"),
        "entry_date": item.get("entry_date"),
        "location_name": item.get("location_name"),
        "latitude": item.get("latitude"),
        "longitude": item.get("longitude"),
        "location_source": item.get("location_source"),
        "tags": _tag_names(item.get("tags")),
        "space_id": str(target_space_id) if target_space_id is not None else None,
        "auto_process": False,
    }
    if payload["entry_date"] is not None:
        parse_entry_date(payload["entry_date"])
    return payload, uploads


async def import_payload(
    db: AsyncSession,
    user: User,
    data: bytes,
    filename: str | None,
    target_space_id: uuid.UUID | None,
) -> dict[str, Any]:
    """Import JSON, Markdown or ZIP data into the personal journal or a space."""
    if not data:
        raise _http(422, "Uploaded file is empty")
    if len(data) > get_settings().max_upload_bytes:
        raise _http(413, "Import file exceeds the upload size limit")
    if target_space_id is not None:
        await get_space_member(
            db, user, target_space_id, {SpaceRole.editor, SpaceRole.owner}
        )

    kind = _guess_import_format(filename, data)
    media: dict[str, _ImportMedia] = {}
    if kind == "zip":
        notes, media = _parse_zip(data)
    elif kind == "json":
        try:
            document = json.loads(data.decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise _http(422, "Uploaded JSON is invalid") from None
        notes = _notes_from_document(document)
    else:
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            raise _http(422, "Uploaded Markdown must be UTF-8") from None
        notes = _notes_from_markdown(text)

    if len(notes) > MAX_IMPORT_NOTES:
        raise _http(413, "Import contains too many notes")

    prepared: list[tuple[dict[str, Any], list[_BlobUpload], list[str]]] = []
    planned_attachments = 0
    for item in notes:
        planned = item.get("attachments") or []
        if isinstance(planned, (list, tuple)):
            planned_attachments += len(planned)
            if planned_attachments > MAX_IMPORT_ATTACHMENTS:
                raise _http(413, "Import contains too many attachments")
        payload, uploads = await _normalize_import_note(
            db, user, item, target_space_id, media
        )
        prepared.append((payload, uploads, _comment_bodies(item.get("comments"))))

    written_keys: list[str] = []
    created_ids: list[str] = []
    attachments_created = 0
    try:
        for payload, uploads, comments in prepared:
            note = await create_note(
                db,
                user,
                payload,
                uploads=uploads,
                source=NoteSource.web,
                commit=False,
                written_keys_out=written_keys,
            )
            for body in comments:
                db.add(Comment(note_id=note.id, author_id=user.id, body=body))
            attachments_created += len(uploads)
            created_ids.append(str(note.id))
        await db.commit()
    except Exception:
        await db.rollback()
        await delete_storage_keys(written_keys)
        raise

    return {
        "ok": True,
        "imported": len(created_ids),
        "notes_created": len(created_ids),
        "attachments_created": attachments_created,
        "note_ids": created_ids,
        "space_id": str(target_space_id) if target_space_id is not None else None,
    }
