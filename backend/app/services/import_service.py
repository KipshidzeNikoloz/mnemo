"""Safe import of JSON, Markdown and ZIP archives into personal/space journals."""

from __future__ import annotations

import base64
import binascii
import io
import json
import re
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import Comment, Note, NoteSource, SpaceRole, User
from app.security.deps import get_space_member
from app.services.notes_service import create_note, parse_entry_date
from app.services.storage_service import EXTENSION_MIME, delete_storage_keys

MAX_IMPORT_NOTES = 500
MAX_IMPORT_ATTACHMENTS = 1000
MAX_ARCHIVE_UNCOMPRESSED = 200 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 5000
MAX_COMMENT_CHARS = 20_000

NOTE_MARKER_RE = re.compile(r"<!--\s*journal-note\s+(\{.*?\})\s*-->", re.DOTALL)


def _http(status_code: int, detail: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail=detail)


def _safe_filename(value: Any, fallback: str = "attachment") -> str:
    raw = value if isinstance(value, str) and value.strip() else fallback
    name = raw.replace("\\", "/").split("/")[-1].strip()
    name = "".join(
        ch for ch in name if ch.isprintable() and ch not in {":", "*", "?", '"', "<", ">", "|"}
    )
    return (name or fallback)[:180]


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
    mime = EXTENSION_MIME.get(suffix, "")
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
            body = text[match.end() : end].strip()
            body_lines = body.splitlines()
            if body_lines and (body_lines[0].startswith("## ") or body_lines[0].startswith("# ")):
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
            body = text[end + 4 :].lstrip("\n")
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


def _attachment_from_metadata(value: Any, media: dict[str, _ImportMedia]) -> _BlobUpload | None:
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
        await get_space_member(db, user, target_space_id, {SpaceRole.editor, SpaceRole.owner})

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
        payload, uploads = await _normalize_import_note(db, user, item, target_space_id, media)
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
