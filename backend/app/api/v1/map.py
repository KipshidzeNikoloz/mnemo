"""Geotagged note map endpoint."""

from __future__ import annotations

import uuid
from datetime import date as Date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import User
from app.schemas.calendar import MapOut
from app.security.deps import get_current_user
from app.services.map_service import map_notes

router = APIRouter(prefix="/map", tags=["map"])


def _parse_date(value: str | None, field: str) -> Date | None:
    if not value:
        return None
    try:
        return Date.fromisoformat(value)
    except (ValueError, TypeError):
        raise HTTPException(status_code=422, detail=f"{field} must be YYYY-MM-DD") from None


@router.get("/notes", response_model=MapOut)
async def get_map_notes(
    space_id: uuid.UUID | None = Query(None),
    tag: str | None = Query(None),
    from_date: str | None = Query(None, alias="from"),
    to_date: str | None = Query(None, alias="to"),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    items = await map_notes(
        db,
        user,
        space_id,
        tag,
        _parse_date(from_date or date_from, "from"),
        _parse_date(to_date or date_to, "to"),
    )
    return {"items": items}
