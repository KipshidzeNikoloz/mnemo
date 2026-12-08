"""Authenticated attachment streaming with single HTTP Range support."""
from __future__ import annotations

import uuid
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import Attachment, AttachmentKind, Note, User
from app.security.deps import get_current_user, get_note_access, get_space_member
from app.services.notes_service import accessible_filter
from app.services.storage_service import (
    attachment_path,
    attachment_thumb_url,
    attachment_url,
    delete_storage_keys,
)

router = APIRouter(prefix="/attachments", tags=["attachments"])

CHUNK_SIZE = 64 * 1024


def _disposition(attachment: Attachment, mime: str) -> str:
    inline = (
        attachment.kind in (AttachmentKind.image, AttachmentKind.audio)
        or mime == "application/pdf"
    )
    filename = attachment.original_filename.replace('"', "")
    filename = "".join(ch for ch in filename if ch not in "\r\n")
    ascii_name = filename.encode("ascii", "ignore").decode("ascii") or "file"
    disposition = "inline" if inline else "attachment"
    return (
        f'{disposition}; filename="{ascii_name}"; '
        f"filename*=UTF-8''{quote(filename, safe='')}"
    )


def _parse_range(header: str, size: int) -> tuple[int, int] | None:
    if not header:
        return None
    if not header.lower().startswith("bytes="):
        raise HTTPException(
            status_code=416,
            detail="Invalid Range header",
            headers={"Content-Range": f"bytes */{size}"},
        )
    spec = header[len("bytes=") :].strip()
    if "," in spec:
        raise HTTPException(
            status_code=416,
            detail="Multiple ranges are not supported",
            headers={"Content-Range": f"bytes */{size}"},
        )
    start_raw, _, end_raw = spec.partition("-")
    try:
        if start_raw == "":
            length = int(end_raw)
            if length <= 0:
                raise ValueError
            start = max(size - length, 0)
            end = size - 1
        else:
            start = int(start_raw)
            end = int(end_raw) if end_raw else size - 1
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=416,
            detail="Invalid Range header",
            headers={"Content-Range": f"bytes */{size}"},
        ) from None
    if start < 0 or start >= size or end < start:
        raise HTTPException(
            status_code=416,
            detail="Range Not Satisfiable",
            headers={"Content-Range": f"bytes */{size}"},
        )
    return start, min(end, size - 1)


def _iter_file(path: Path, start: int, length: int) -> Iterator[bytes]:
    with path.open("rb") as handle:
        handle.seek(start)
        remaining = length
        while remaining > 0:
            chunk = handle.read(min(CHUNK_SIZE, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk


@router.get("")
async def list_attachments(
    space_id: uuid.UUID | None = Query(None),
    kind: AttachmentKind | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    if space_id is not None:
        await get_space_member(db, user, space_id)

    statement = (
        select(Attachment, Note)
        .join(Note, Note.id == Attachment.note_id)
        .where(accessible_filter(user, space_id))
        .order_by(Attachment.created_at.desc())
        .limit(200)
    )
    if kind is not None:
        statement = statement.where(Attachment.kind == kind)

    rows = (await db.execute(statement)).all()
    items = []
    for attachment, note in rows:
        items.append(
            {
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
                "created_at": attachment.created_at,
                "note": {
                    "id": note.id,
                    "title": note.title,
                    "snippet": " ".join((note.body or "").split())[:120] or None,
                    "entry_date": note.entry_date,
                    "space_id": note.space_id,
                },
            }
        )
    return {"items": items}


@router.get("/{attachment_id}")
async def download_attachment(
    attachment_id: uuid.UUID,
    request: Request,
    variant: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    attachment = await db.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    await get_note_access(db, user, attachment.note_id, "read")

    if variant == "thumb":
        if not attachment.thumb_storage_key:
            raise HTTPException(status_code=404, detail="Thumbnail not found")
        path = attachment_path(attachment.thumb_storage_key)
        media_type = "image/webp"
    else:
        path = attachment_path(attachment.storage_key)
        media_type = attachment.mime_type

    if not path.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    size = path.stat().st_size
    headers = {
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": _disposition(attachment, media_type),
    }
    byte_range = _parse_range(request.headers.get("range", ""), size)
    if byte_range is None:
        headers["Content-Length"] = str(size)
        return StreamingResponse(
            _iter_file(path, 0, size), media_type=media_type, headers=headers
        )

    start, end = byte_range
    length = end - start + 1
    headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    headers["Content-Length"] = str(length)
    return StreamingResponse(
        _iter_file(path, start, length),
        status_code=206,
        media_type=media_type,
        headers=headers,
    )


@router.delete("/{attachment_id}")
async def delete_attachment(
    attachment_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    attachment = await db.get(Attachment, attachment_id)
    if attachment is None:
        raise HTTPException(status_code=404, detail="Attachment not found")
    await get_note_access(db, user, attachment.note_id, "write")
    keys = [attachment.storage_key]
    if attachment.thumb_storage_key:
        keys.append(attachment.thumb_storage_key)
    await db.delete(attachment)
    await db.commit()
    await delete_storage_keys(keys)
    return {"ok": True}
