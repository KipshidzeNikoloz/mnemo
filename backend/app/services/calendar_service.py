"""Calendar month/day aggregation over accessible notes and date references."""
from __future__ import annotations

import calendar as pycalendar
import re
import uuid
from datetime import date

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Note, NoteDateRef, User
from app.security.deps import get_space_member
from app.services.notes_service import accessible_filter, serialize_notes

MONTH_RE = re.compile(r"^(\d{4})-(\d{2})$")


def month_bounds(month: str) -> tuple[date, date]:
    match = MONTH_RE.match((month or "").strip())
    if not match:
        raise HTTPException(status_code=422, detail="month must be YYYY-MM")
    year, month_number = int(match.group(1)), int(match.group(2))
    if month_number < 1 or month_number > 12:
        raise HTTPException(status_code=422, detail="month must be YYYY-MM")
    start = date(year, month_number, 1)
    if month_number == 12:
        end = date(year + 1, 1, 1)
    else:
        end = date(year, month_number + 1, 1)
    return start, end


async def calendar_month(
    db: AsyncSession, user: User, month: str, space_id: uuid.UUID | None
) -> list[dict[str, object]]:
    if space_id is not None:
        await get_space_member(db, user, space_id)
    start, end = month_bounds(month)
    scope = accessible_filter(user, space_id)

    entry_rows = await db.execute(
        select(Note.entry_date, func.count(Note.id))
        .where(scope, Note.entry_date >= start, Note.entry_date < end)
        .group_by(Note.entry_date)
    )
    entry_counts = {day: int(count) for day, count in entry_rows.all()}

    ref_rows = await db.execute(
        select(NoteDateRef.target_date, func.count(NoteDateRef.id))
        .join(Note, Note.id == NoteDateRef.note_id)
        .where(
            scope,
            NoteDateRef.target_date >= start,
            NoteDateRef.target_date < end,
        )
        .group_by(NoteDateRef.target_date)
    )
    ref_counts = {day: int(count) for day, count in ref_rows.all()}

    days_in_month = pycalendar.monthrange(start.year, start.month)[1]
    result: list[dict[str, object]] = []
    for offset in range(days_in_month):
        current = date(start.year, start.month, offset + 1)
        result.append(
            {
                "date": current,
                "entry_count": entry_counts.get(current, 0),
                "ref_count": ref_counts.get(current, 0),
            }
        )
    return result


async def calendar_day(
    db: AsyncSession, user: User, day: date, space_id: uuid.UUID | None
) -> tuple[list[dict], list[dict]]:
    if space_id is not None:
        await get_space_member(db, user, space_id)
    scope = accessible_filter(user, space_id)

    entry_rows = await db.execute(
        select(Note)
        .where(scope, Note.entry_date == day)
        .order_by(Note.created_at.desc())
    )
    entries = list(entry_rows.scalars().all())

    ref_rows = await db.execute(
        select(Note)
        .join(NoteDateRef, NoteDateRef.note_id == Note.id)
        .where(scope, NoteDateRef.target_date == day)
        .distinct()
        .order_by(Note.created_at.desc())
    )
    entry_ids = {note.id for note in entries}
    references = [note for note in ref_rows.scalars().all() if note.id not in entry_ids]

    return (
        await serialize_notes(db, entries, user),
        await serialize_notes(db, references, user),
    )
