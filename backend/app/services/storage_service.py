"""Authenticated media storage: validation, thumbnails, durations and cleanup."""
from __future__ import annotations

import asyncio
import codecs
import io
import logging
import mimetypes
import os
import tempfile
import uuid
import zipfile
from pathlib import Path

from fastapi import HTTPException, UploadFile, status
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import Attachment, AttachmentKind, Note, User

LEGACY = logging.getLogger(__name__)

# Exact whitelist from the contract. Anything else is rejected.
MIME_KIND: dict[str, AttachmentKind] = {
    "image/jpeg": AttachmentKind.image,
    "image/png": AttachmentKind.image,
    "image/webp": AttachmentKind.image,
    "image/gif": AttachmentKind.image,
    "application/pdf": AttachmentKind.document,
    "text/plain": AttachmentKind.document,
    "text/markdown": AttachmentKind.document,
    "text/csv": AttachmentKind.document,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (
        AttachmentKind.document
    ),
    "audio/webm": AttachmentKind.audio,
    "audio/mp4": AttachmentKind.audio,
    "audio/ogg": AttachmentKind.audio,
    "audio/mpeg": AttachmentKind.audio,
    "audio/wav": AttachmentKind.audio,
}

EXTENSION_MIME: dict[str, str] = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".csv": "text/csv",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".webm": "audio/webm",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
}

TEXT_TYPES = {"text/plain", "text/markdown", "text/csv"}
CHUNK = 1024 * 1024
THUMB_MAX = (480, 480)
IMAGE_MAX = (2048, 2048)
WEBP_QUALITY = 82


def _media_root() -> Path:
    return Path(get_settings().media_dir)


def _clean_filename(filename: str | None) -> str:
    name = (filename or "upload").replace("\\", "/").split("/")[-1].strip()
    name = "".join(ch for ch in name if ch.isprintable())
    return (name or "upload")[:255]


def _normalize_mime(value: str | None) -> str:
    return (value or "").split(";", 1)[0].strip().lower()


def _is_docx_path(path: Path) -> bool:
    try:
        with zipfile.ZipFile(path) as archive:
            return "word/document.xml" in archive.namelist()
    except (zipfile.BadZipFile, OSError):
        return False


def _head_bytes(path: Path, size: int = 16) -> bytes:
    with path.open("rb") as handle:
        return handle.read(size)


def _text_ok_path(path: Path) -> bool:
    decoder = codecs.getincrementaldecoder("utf-8")("strict")
    head = ""
    try:
        with path.open("rb") as handle:
            while True:
                chunk = handle.read(CHUNK)
                if not chunk:
                    break
                if b"\x00" in chunk:
                    return False
                text = decoder.decode(chunk)
                if len(head) < 64:
                    head = (head + text)[:64]
            decoder.decode(b"", final=True)
    except UnicodeDecodeError:
        return False
    stripped = head.lstrip().lower()
    return not stripped.startswith(
        ("<svg", "<!doctype html", "<html", "<?xml", "<script")
    )


def _magic_ok_path(mime: str, path: Path) -> bool:
    if mime == "application/pdf":
        return _head_bytes(path, 5).startswith(b"%PDF-")
    if mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        return _is_docx_path(path)
    if mime in TEXT_TYPES:
        return _text_ok_path(path)
    data = _head_bytes(path, 12)
    if mime == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff")
    if mime == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if mime == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if mime == "image/gif":
        return data.startswith(b"GIF87a") or data.startswith(b"GIF89a")
    if mime == "audio/webm":
        return data.startswith(b"\x1a\x45\xdf\xa3")
    if mime == "audio/mp4":
        return len(data) >= 12 and data[4:8] == b"ftyp"
    if mime == "audio/ogg":
        return data.startswith(b"OggS")
    if mime == "audio/mpeg":
        return data.startswith(b"ID3") or (
            len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0
        )
    if mime == "audio/wav":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE"
    return False


def resolve_mime(filename: str, declared: str | None) -> str:
    """Pick a whitelisted MIME type from the declared type or extension."""
    raw = _normalize_mime(declared)
    if raw in {"image/svg+xml", "text/html", "application/xhtml+xml"}:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file type",
        )
    mime = raw if raw in MIME_KIND else ""
    if not mime:
        guessed = EXTENSION_MIME.get(Path(filename).suffix.lower(), "")
        if guessed:
            mime = guessed
    if not mime:
        guessed, _ = mimetypes.guess_type(filename)
        mime = _normalize_mime(guessed)
    if mime not in MIME_KIND:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file type",
        )
    return mime


def validate_content(mime: str, path: Path) -> None:
    """Reject files whose bytes do not match the resolved MIME type."""
    if not _magic_ok_path(mime, path):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="File content does not match its type",
        )


async def _stream_to_temp(upload: UploadFile, root: Path) -> tuple[Path, int]:
    """Stream one upload to a temp file, enforcing the per-file size limit."""
    limit = get_settings().max_upload_bytes
    descriptor, raw_path = await asyncio.to_thread(
        tempfile.mkstemp, dir=root, prefix=".upload-"
    )
    path = Path(raw_path)
    size = 0
    try:
        with os.fdopen(descriptor, "wb") as handle:
            while True:
                chunk = await upload.read(CHUNK)
                if not chunk:
                    break
                size += len(chunk)
                if size > limit:
                    raise HTTPException(
                        status_code=413,
                        detail=(
                            f"File exceeds the {get_settings().max_upload_mb} MB limit"
                        ),
                    )
                handle.write(chunk)
    except BaseException:
        _unlink([path])
        raise
    if size == 0:
        _unlink([path])
        raise HTTPException(status_code=422, detail="Uploaded file is empty")
    return path, size


def _write_file(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def _to_webp_path(source: Path) -> bytes:
    """Normalise an uploaded image file to WebP capped at IMAGE_MAX, or raise 415."""
    try:
        with Image.open(source) as image:
            image.thumbnail(IMAGE_MAX)
            if image.mode not in ("RGB", "RGBA"):
                image = image.convert("RGBA")
            output = io.BytesIO()
            image.save(output, format="WEBP", quality=WEBP_QUALITY)
            converted = output.getvalue()
    except Exception as exc:  # noqa: BLE001 - bad image data must be rejected
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Could not convert image to WebP",
        ) from exc
    if not converted:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Could not convert image to WebP",
        )
    return converted


def _make_thumbnail(source: Path, destination: Path) -> str | None:
    try:
        with Image.open(source) as image:
            image.thumbnail(THUMB_MAX)
            if image.mode not in ("RGB", "RGBA"):
                image = image.convert("RGBA")
            destination.parent.mkdir(parents=True, exist_ok=True)
            image.save(destination, format="WEBP", quality=82)
        return destination.name
    except Exception:  # noqa: BLE001 - a bad image must not break the upload
        LEGACY.warning("thumbnail generation failed for %s", source, exc_info=True)
        return None


async def _ffprobe_duration(path: Path) -> float | None:
    try:
        process = await asyncio.create_subprocess_exec(
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=nw=1:nk=1",
            str(path),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            stdout, _ = await asyncio.wait_for(process.communicate(), timeout=20)
        except asyncio.TimeoutError:
            process.kill()
            await process.wait()
            return None
        if process.returncode != 0:
            return None
        value = stdout.decode("utf-8", "ignore").strip()
        return float(value) if value else None
    except (OSError, ValueError):
        return None


def _unlink(paths: list[Path]) -> None:
    for path in paths:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            LEGACY.warning("could not remove %s", path, exc_info=True)


async def save_uploads(
    db: AsyncSession, user: User, note_id: uuid.UUID, uploads: list[UploadFile]
) -> list[Attachment]:
    """Stream uploads to disk and stage Attachment rows (flush, no commit)."""
    if not uploads:
        return []
    settings = get_settings()
    max_files = settings.max_files_per_note
    if settings.storage_quota_mb > 0:
        await db.execute(select(User.id).where(User.id == user.id).with_for_update())
    await db.execute(select(Note.id).where(Note.id == note_id).with_for_update())
    existing = int(
        await db.scalar(
            select(func.count(Attachment.id)).where(Attachment.note_id == note_id)
        )
        or 0
    )
    if len(uploads) > max_files or existing + len(uploads) > max_files:
        raise HTTPException(
            status_code=422,
            detail=f"A note can have at most {max_files} files",
        )

    root = _media_root()
    root.mkdir(parents=True, exist_ok=True)

    staged: list[tuple[str, str, AttachmentKind, Path, int]] = []
    temporary: list[Path] = []
    written: list[Path] = []
    attachments: list[Attachment] = []
    try:
        for upload in uploads:
            filename = _clean_filename(getattr(upload, "filename", None))
            mime = resolve_mime(filename, getattr(upload, "content_type", None))
            kind = MIME_KIND[mime]
            path, size = await _stream_to_temp(upload, root)
            temporary.append(path)
            validate_content(mime, path)
            staged.append((filename, mime, kind, path, size))

        quota_mb = settings.storage_quota_mb
        if quota_mb > 0:
            used = int(
                await db.scalar(
                    select(func.coalesce(func.sum(Attachment.size_bytes), 0)).where(
                        Attachment.uploader_id == user.id
                    )
                )
                or 0
            )
            incoming = sum(item[4] for item in staged)
            if used + incoming > quota_mb * 1024 * 1024:
                raise HTTPException(
                    status_code=413,
                    detail="Storage quota exceeded",
                )

        for filename, mime, kind, temp_path, streamed in staged:
            if kind == AttachmentKind.image:
                data: bytes | None = await asyncio.to_thread(
                    _to_webp_path, temp_path
                )
                mime = "image/webp"
                storage_key = f"{uuid.uuid4()}.webp"
                size_bytes = len(data)
            else:
                data = None
                storage_key = str(uuid.uuid4())
                size_bytes = streamed
            path = root / storage_key
            if data is not None:
                await asyncio.to_thread(_write_file, path, data)
                _unlink([temp_path])
                temporary.remove(temp_path)
            else:
                await asyncio.to_thread(os.replace, temp_path, path)
                temporary.remove(temp_path)
            written.append(path)

            thumb_key: str | None = None
            if kind == AttachmentKind.image:
                thumb_path = root / f"{storage_key}_thumb.webp"
                generated = await asyncio.to_thread(
                    _make_thumbnail, path, thumb_path
                )
                if generated:
                    written.append(thumb_path)
                    thumb_key = generated

            duration: float | None = None
            if kind == AttachmentKind.audio:
                duration = await _ffprobe_duration(path)

            attachment = Attachment(
                note_id=note_id,
                uploader_id=user.id,
                kind=kind,
                original_filename=filename,
                mime_type=mime,
                size_bytes=size_bytes,
                storage_key=storage_key,
                thumb_storage_key=thumb_key,
                duration_seconds=duration,
            )
            db.add(attachment)
            attachments.append(attachment)
        await db.flush()
        return attachments
    except Exception:
        _unlink([*temporary, *written])
        raise


async def delete_storage_keys(keys: list[str]) -> None:
    if not keys:
        return
    root = _media_root().resolve()

    def remove() -> None:
        for key in keys:
            candidate = (root / key).resolve()
            if root not in candidate.parents:
                continue
            try:
                candidate.unlink(missing_ok=True)
            except OSError:
                LEGACY.warning("could not remove %s", candidate, exc_info=True)

    await asyncio.to_thread(remove)


def attachment_path(storage_key: str) -> Path:
    root = _media_root().resolve()
    candidate = (root / storage_key).resolve()
    if root not in candidate.parents:
        raise HTTPException(status_code=404, detail="File not found")
    return candidate


def attachment_dto(attachment: Attachment) -> dict:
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


def attachment_url(attachment: Attachment) -> str:
    return f"/api/v1/attachments/{attachment.id}"


def attachment_thumb_url(attachment: Attachment) -> str | None:
    if not attachment.thumb_storage_key:
        return None
    return f"/api/v1/attachments/{attachment.id}?variant=thumb"
