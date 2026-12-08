"""Authenticated personal/space export and import endpoints."""
from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from fastapi.responses import FileResponse, Response
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask

from app.config import get_settings
from app.db.base import get_db
from app.db.models import User
from app.security.deps import get_current_user
from app.services.export_service import (
    export_json,
    export_markdown,
    export_zip,
    import_payload,
)

router = APIRouter(prefix="/export", tags=["export"])

EXPORT_FORMATS = {"zip", "json", "markdown", "md"}


def _unlink_quietly(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def _content_disposition(filename: str) -> dict[str, str]:
    return {"Content-Disposition": f'attachment; filename="{filename}"'}


def _manual_space_id(value: str | None) -> uuid.UUID | None:
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(status_code=422, detail="Invalid space_id") from None


@router.get("")
async def export_data(
    format: str = Query("zip"),
    space_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
):
    requested = (format or "zip").strip().lower()
    if requested not in EXPORT_FORMATS:
        raise HTTPException(
            status_code=422, detail="format must be zip, json or markdown"
        )

    if requested == "zip":
        path, filename = await export_zip(db, user, space_id)
        return FileResponse(
            path,
            media_type="application/zip",
            headers=_content_disposition(filename),
            background=BackgroundTask(_unlink_quietly, path),
        )

    if requested in {"markdown", "md"}:
        content = await export_markdown(db, user, space_id)
        return Response(
            content=content.encode("utf-8"),
            media_type="text/markdown; charset=utf-8",
            headers=_content_disposition("journal-export.md"),
        )

    document = await export_json(db, user, space_id)
    return Response(
        content=json.dumps(document, ensure_ascii=False, indent=2).encode("utf-8"),
        media_type="application/json",
        headers=_content_disposition("journal-export.json"),
    )


@router.post("/import")
async def import_data(
    request: Request,
    file: UploadFile | None = File(None),
    upload: UploadFile | None = File(None),
    space_id: str | None = Form(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict[str, Any]:
    incoming = file or upload
    if incoming is None:
        raise HTTPException(status_code=422, detail="file is required")

    target_space_id = _manual_space_id(
        space_id or request.query_params.get("space_id")
    )

    limit = get_settings().max_upload_bytes
    data = await incoming.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail="Import file exceeds the upload size limit")

    return await import_payload(
        db,
        user,
        data,
        incoming.filename,
        target_space_id,
    )
