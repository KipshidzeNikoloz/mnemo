"""Attachment DTOs."""

from __future__ import annotations

import uuid

from pydantic import BaseModel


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
