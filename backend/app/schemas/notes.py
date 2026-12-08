"""Pydantic v2 schemas for notes and their nested DTOs."""
from __future__ import annotations

import uuid
from datetime import date, datetime, time

from pydantic import BaseModel, ConfigDict, Field


class AuthorOut(BaseModel):
    id: uuid.UUID
    display_name: str
    username: str


class TagRefOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    color: str | None = None


class AttachmentOut(BaseModel):
    id: uuid.UUID
    kind: str
    mime_type: str
    original_filename: str
    size_bytes: int
    duration_seconds: float | None = None
    transcript: str | None = None
    url: str
    thumb_url: str | None = None


class DateRefOut(BaseModel):
    target_date: date
    target_time: time | None = None
    label: str | None = None
    raw_expression: str


class ActiveJobOut(BaseModel):
    id: uuid.UUID
    stage: str
    status: str


class NoteOut(BaseModel):
    id: uuid.UUID
    author: AuthorOut
    space_id: uuid.UUID | None = None
    title: str | None = None
    body: str
    summary: str | None = None
    transcript_text: str | None = None
    entry_date: date
    location_name: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    location_source: str
    source: str
    tags: list[TagRefOut] = Field(default_factory=list)
    attachments: list[AttachmentOut] = Field(default_factory=list)
    date_refs: list[DateRefOut] = Field(default_factory=list)
    comments_count: int = 0
    active_job: ActiveJobOut | None = None
    has_pending_review: bool = False
    pending_suggestion: dict | None = None
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
    telegram_msg_id: int | None = None
    pinned_at: datetime | None = None


class NoteListOut(BaseModel):
    items: list[NoteOut] = Field(default_factory=list)
    next_cursor: str | None = None
    pinned: list[NoteOut] = Field(default_factory=list)
    page: int | None = None
    per_page: int | None = None
    total: int | None = None
    pages: int | None = None


class NoteUpdateIn(BaseModel):
    """PATCH body. ``model_fields_set`` distinguishes omitted from explicit null."""

    title: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=100_000)
    summary: str | None = Field(default=None, max_length=5_000)
    transcript_text: str | None = Field(default=None, max_length=100_000)
    entry_date: date | str | None = None
    location_name: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    location_source: str | None = None
    pinned: bool | None = None


class ReprocessIn(BaseModel):
    tasks: list[str] | None = None


class NoteTagIn(BaseModel):
    tag_id: uuid.UUID | None = None
    name: str | None = None
    color: str | None = None


class OkOut(BaseModel):
    ok: bool = True
