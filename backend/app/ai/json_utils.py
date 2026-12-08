"""Defensive JSON extraction for free-form model output."""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator

_FENCE_RE = re.compile(r"^```(?:json|JSON)?\s*|\s*```$", re.MULTILINE)


class EnrichmentResult(BaseModel):
    """Validated enrichment payload returned by text providers."""

    model_config = ConfigDict(extra="ignore")

    title: str | None = None
    summary: str | None = None
    tags: list[str] = Field(default_factory=list, max_length=5)

    @model_validator(mode="before")
    @classmethod
    def _sanitize(cls, value: Any) -> Any:
        if not isinstance(value, dict):
            return value
        cleaned: dict[str, Any] = {}
        title = value.get("title")
        cleaned["title"] = title.strip() if isinstance(title, str) and title.strip() else None
        summary = value.get("summary")
        cleaned["summary"] = (
            summary.strip() if isinstance(summary, str) and summary.strip() else None
        )
        tags = value.get("tags")
        if isinstance(tags, str):
            tags = [part.strip() for part in tags.split(",")]
        if not isinstance(tags, (list, tuple, set)):
            tags = []
        result: list[str] = []
        seen: set[str] = set()
        for item in tags:
            if not isinstance(item, str):
                continue
            name = item.strip().lstrip("#").strip()
            if not name or name.casefold() in seen:
                continue
            seen.add(name.casefold())
            result.append(name[:60])
            if len(result) == 5:
                break
        cleaned["tags"] = result
        return cleaned


def extract_json(raw: str) -> dict[str, Any]:
    """Strip markdown fences, isolate the first JSON object and validate it."""
    if not isinstance(raw, str):
        raise ValueError("Model response is not text")
    text = _FENCE_RE.sub("", raw.strip()).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end < start:
        raise ValueError("Model response did not contain a JSON object")
    candidate = text[start : end + 1]
    try:
        data = json.loads(candidate)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Model response was not valid JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise ValueError("Model response JSON was not an object")
    validated = EnrichmentResult.model_validate(data)
    return validated.model_dump()
