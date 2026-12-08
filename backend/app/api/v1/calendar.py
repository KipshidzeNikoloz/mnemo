"""Calendar month and day views."""

from __future__ import annotations

import uuid
from datetime import date as Date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import User
from app.schemas.calendar import CalendarDayOut, CalendarOut
from app.security.deps import get_current_user
from app.services.calendar_service import calendar_day, calendar_month

router = APIRouter(prefix="/calendar", tags=["calendar"])


def _parse_date(value: str) -> Date:
    try:
        return Date.fromisoformat(value)
    except (ValueError, TypeError):
        raise HTTPException(status_code=422, detail="date must be YYYY-MM-DD") from None


@router.get("", response_model=CalendarOut)
async def get_calendar(
    month: str = Query(...),
    space_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    days = await calendar_month(db, user, month, space_id)
    return {"days": days}


@router.get("/day", response_model=CalendarDayOut)
async def get_calendar_day(
    date: str = Query(...),
    space_id: uuid.UUID | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    entries, references = await calendar_day(db, user, _parse_date(date), space_id)
    return {"entries": entries, "references": references}
