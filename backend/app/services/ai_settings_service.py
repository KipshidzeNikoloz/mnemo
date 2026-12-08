"""Per-user AI preferences layered over the admin-owned provider configuration."""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.providers import REVIEW_MODES, audio_config_present, text_config_present
from app.db.models import User
from app.services.server_ai_settings import (
    effective_server_ai_settings,
    public_server_ai_settings,
)

BOOL_KEYS = ("auto_transcribe", "auto_title", "auto_summary", "auto_tags")
USER_SETTING_KEYS = (*BOOL_KEYS, "review_mode", "custom_prompt")
MAX_CUSTOM_PROMPT = 4000


def _user_defaults() -> dict[str, Any]:
    return {
        "auto_transcribe": False,
        "auto_title": True,
        "auto_summary": True,
        "auto_tags": True,
        "review_mode": "review_required",
        "custom_prompt": "",
    }


def _stored_preferences(user: User) -> dict[str, Any]:
    stored = dict(user.ai_settings or {})
    base = _user_defaults()
    for key in USER_SETTING_KEYS:
        if key in stored:
            base[key] = stored[key]
    return base


def resolved_settings(user: User) -> dict[str, Any]:
    """Provider settings come from the admin; only preferences are per-user."""
    result = effective_server_ai_settings()
    preferences = _stored_preferences(user)
    for key in BOOL_KEYS:
        result[key] = bool(preferences.get(key))
    review_mode = str(preferences.get("review_mode") or "").strip().lower()
    result["review_mode"] = review_mode if review_mode in REVIEW_MODES else "review_required"
    custom_prompt = preferences.get("custom_prompt")
    result["custom_prompt"] = custom_prompt.strip() if isinstance(custom_prompt, str) else ""
    result["text_configured"] = text_config_present(result)
    result["audio_configured"] = audio_config_present(result)
    return result


def public_settings(user: User) -> dict[str, Any]:
    preferences = resolved_settings(user)
    server = public_server_ai_settings()
    return {
        "auto_transcribe": preferences["auto_transcribe"],
        "auto_title": preferences["auto_title"],
        "auto_summary": preferences["auto_summary"],
        "auto_tags": preferences["auto_tags"],
        "review_mode": preferences["review_mode"],
        "custom_prompt": preferences["custom_prompt"],
        "text_configured": server["text_configured"],
        "audio_configured": server["audio_configured"],
    }


def _coerce_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "on"}
    return bool(value)


async def update_settings(db: AsyncSession, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    """Persist only per-user automation, review and prompt preferences."""
    if not isinstance(payload, dict):
        raise ValueError("Settings payload must be an object")
    current = _stored_preferences(user)
    updated = {key: current[key] for key in USER_SETTING_KEYS if key in current}

    for key in BOOL_KEYS:
        if key in payload:
            updated[key] = _coerce_bool(payload[key])
    if "review_mode" in payload:
        mode = str(payload.get("review_mode") or "").strip().lower()
        if mode not in REVIEW_MODES:
            raise ValueError("Invalid review mode")
        updated["review_mode"] = mode
    if "custom_prompt" in payload:
        value = payload.get("custom_prompt")
        if value is None:
            updated["custom_prompt"] = ""
        elif not isinstance(value, str):
            raise ValueError("Custom prompt must be text")
        else:
            prompt = value.strip()
            if len(prompt) > MAX_CUSTOM_PROMPT:
                raise ValueError(f"Custom prompt must be at most {MAX_CUSTOM_PROMPT} characters")
            updated["custom_prompt"] = prompt

    for key in USER_SETTING_KEYS:
        updated.setdefault(key, current[key])
    # Obsolete per-user provider/credential fields are discarded on the next save.
    user.ai_settings = updated
    await db.flush()
    return public_settings(user)
