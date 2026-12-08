"""Calendar and map response schemas."""

from __future__ import annotations

import uuid
from datetime import date as Date

from pydantic import BaseModel, Field

from app.schemas.notes import NoteOut


class CalendarDay(BaseModel):
    date: Date
    entry_count: int = 0
    ref_count: int = 0


class CalendarOut(BaseModel):
    days: list[CalendarDay] = Field(default_factory=list)


class CalendarDayOut(BaseModel):
    entries: list[NoteOut] = Field(default_factory=list)
    references: list[NoteOut] = Field(default_factory=list)


class MapNote(BaseModel):
    id: uuid.UUID
    title: str | None = None
    snippet: str
    entry_date: Date
    latitude: float
    longitude: float
    location_name: str | None = None
    thumb_url: str | None = None


class MapOut(BaseModel):
    items: list[MapNote] = Field(default_factory=list)
