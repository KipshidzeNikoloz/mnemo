"""Helpers for ``[[note:<uuid>|label]]`` references between journal notes."""

from __future__ import annotations

import re
import uuid
from collections.abc import Mapping
from typing import Any

LINK_RE = re.compile(
    r"\[\[note:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})"
    r"(?:\|([^\]]*))?\]\]"
)


def extract_note_links(text: str | None) -> list[uuid.UUID]:
    """Return referenced note IDs in order of first appearance, without duplicates."""
    if not text:
        return []
    seen: set[uuid.UUID] = set()
    ids: list[uuid.UUID] = []
    for match in LINK_RE.finditer(text):
        try:
            note_id = uuid.UUID(match.group(1))
        except (ValueError, AttributeError, TypeError):
            continue
        if note_id in seen:
            continue
        seen.add(note_id)
        ids.append(note_id)
    return ids


def _label(note: Any, fallback: str | None) -> str:
    if isinstance(note, Mapping):
        title = note.get("title")
        snippet = note.get("snippet") or note.get("summary") or note.get("body")
    else:
        title = getattr(note, "title", None)
        snippet = (
            getattr(note, "summary", None)
            or getattr(note, "body", None)
            or getattr(note, "transcript_text", None)
        )
    if isinstance(title, str) and title.strip():
        return title.strip()
    if isinstance(snippet, str) and snippet.strip():
        collapsed = " ".join(snippet.split())
        if collapsed:
            return collapsed[:120]
    if isinstance(fallback, str) and fallback.strip():
        return fallback.strip()
    return "unavailable"


def render_note_links(text: str | None, notes_by_id: Mapping[uuid.UUID, Any]) -> str:
    """Replace link tokens with human-readable labels for AI prompt input."""
    if not text:
        return text or ""

    def _replacement(match: re.Match[str]) -> str:
        try:
            note_id = uuid.UUID(match.group(1))
        except (ValueError, AttributeError, TypeError):
            return match.group(0)
        notice = notes_by_id.get(note_id)
        return f"[linked note: {_label(notice, match.group(2))}]"

    return LINK_RE.sub(_replacement, text)
