"""Comment request/response schemas."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.notes import AuthorOut


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=10000)


class CommentOut(BaseModel):
    id: uuid.UUID
    note_id: uuid.UUID
    author: AuthorOut
    body: str
    created_at: datetime
    updated_at: datetime
