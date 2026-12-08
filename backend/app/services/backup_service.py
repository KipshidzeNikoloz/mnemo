"""Consistent full-instance backup archive creation."""

from __future__ import annotations

import asyncio
import json
import uuid
import zipfile
from collections.abc import Iterator
from datetime import date, datetime, time
from enum import Enum
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.base import engine
from app.db.models import (
    AppSetting,
    Attachment,
    Comment,
    Note,
    NoteDateRef,
    NoteTag,
    ProcessingJob,
    Space,
    SpaceMember,
    Tag,
    User,
)


def _jsonable(value: Any) -> Any:
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return value


async def _dump_rows(
    db: AsyncSession, model: type, *, exclude: set[str] | None = None
) -> list[dict[str, Any]]:
    columns = [
        column
        for column in model.__table__.columns
        if column.name not in (exclude or set()) and column.computed is None
    ]
    result = await db.execute(select(*columns))
    return [
        {column.name: _jsonable(row._mapping[column.name]) for column in columns} for row in result
    ]


# Custom headers are stored encrypted under *_custom_headers_encrypted; legacy
# plaintext keys must never be included in an exported backup.
_PLAINTEXT_HEADER_KEYS = frozenset({"text_custom_headers", "audio_custom_headers"})


async def _dump_users(db: AsyncSession) -> list[dict[str, Any]]:
    rows = await _dump_rows(db, User, exclude={"password_hash"})
    for row in rows:
        ai_settings = row.get("ai_settings")
        if isinstance(ai_settings, dict):
            row["ai_settings"] = {
                key: value
                for key, value in ai_settings.items()
                if key not in _PLAINTEXT_HEADER_KEYS
            }
    return rows


async def _snapshot_rows() -> dict[str, list]:
    """Read every backed-up table inside one repeatable-read transaction.

    A dedicated session is used so the request's session (which has already
    served the auth lookup) cannot leak a different transaction snapshot into
    the backup.  Postgres otherwise defaults to READ COMMITTED, where each
    statement could observe a different point in time and foreign keys could
    point at rows written between statements.
    """
    execution_options: dict[str, Any] = {}
    if engine.dialect.name == "postgresql":
        execution_options["isolation_level"] = "REPEATABLE READ"
    bind = engine.execution_options(**execution_options) if execution_options else engine
    async with AsyncSession(bind=bind, expire_on_commit=False) as snapshot_db:
        async with snapshot_db.begin():
            return {
                "users": await _dump_users(snapshot_db),
                "spaces": await _dump_rows(snapshot_db, Space),
                "members": await _dump_rows(snapshot_db, SpaceMember),
                "notes": await _dump_rows(snapshot_db, Note),
                "note_date_refs": await _dump_rows(snapshot_db, NoteDateRef),
                "tags": await _dump_rows(snapshot_db, Tag),
                "note_tags": await _dump_rows(snapshot_db, NoteTag),
                "comments": await _dump_rows(snapshot_db, Comment),
                "attachments": await _dump_rows(snapshot_db, Attachment),
                "processing_jobs": await _dump_rows(snapshot_db, ProcessingJob),
                "app_settings": await _dump_rows(snapshot_db, AppSetting),
            }


def _build_backup_archive(destination: Path, data: dict[str, list], media_root: Path) -> None:
    """Write the zip on a worker thread; only filesystem I/O happens here."""
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(
            "data.json",
            json.dumps(data, ensure_ascii=False, default=str),
        )
        if media_root.is_dir():
            for path in sorted(media_root.rglob("*")):
                if path.is_file():
                    archive.write(path, f"media/{path.relative_to(media_root).as_posix()}")


async def write_backup_archive(destination: Path) -> None:
    data = await _snapshot_rows()
    media_root = Path(get_settings().media_dir)
    await asyncio.to_thread(_build_backup_archive, destination, data, media_root)


def file_stream_yielder(path: Path) -> Iterator[bytes]:
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            yield chunk
