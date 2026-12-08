"""Admin-owned, server-wide AI provider configuration.

Provider credentials live in ``app_settings`` (JSONB) with API keys and custom
header values encrypted by Fernet. Runtime provider resolution reads the
effective values from the process settings object, which is populated from the
environment at boot and overlaid from the database by ``load_server_ai_settings``.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import validate_optional_base_url
from app.ai.providers import (
    AUDIO_PROVIDERS,
    JSON_MODES,
    TEXT_PROVIDERS,
    audio_config_present,
    text_config_present,
)
from app.config import get_settings
from app.security.crypto import decrypt_secret, encrypt_secret, mask_plain_secret
from app.services.server_settings import get_setting, set_setting

logger = logging.getLogger(__name__)

SERVER_AI_SETTINGS_KEY = "ai_providers"
SECRET_KEYS = ("text_api_key_encrypted", "audio_api_key_encrypted")
HEADER_KEYS = ("text_custom_headers_encrypted", "audio_custom_headers_encrypted")
URL_KEYS = ("text_base_url", "audio_base_url")
BOOL_FIELDS = ("text_configured", "audio_configured")


def _defaults() -> dict[str, Any]:
    settings = get_settings()
    return {
        "text_provider": (settings.default_text_provider or "openai_compatible").lower(),
        "text_base_url": (settings.default_text_base_url or "").strip(),
        "text_api_key": (settings.default_text_api_key or "").strip() or None,
        "text_model": (settings.default_text_model or "").strip(),
        "text_json_mode": (settings.default_text_json_mode or "auto").lower(),
        "text_custom_headers": dict(settings.default_text_custom_headers or {}),
        "audio_provider": (settings.default_audio_provider or "openai_compatible_audio").lower(),
        "audio_base_url": (settings.default_audio_base_url or "").strip(),
        "audio_api_key": (settings.default_audio_api_key or "").strip() or None,
        "audio_model": (settings.default_audio_model or "").strip(),
        "audio_language": (settings.default_audio_language or "").strip(),
        "audio_custom_headers": dict(settings.default_audio_custom_headers or {}),
    }


def effective_server_ai_settings() -> dict[str, Any]:
    """Plaintext provider configuration currently used by workers and the API."""
    return _defaults()


def public_server_ai_settings() -> dict[str, Any]:
    """Masked provider configuration for the admin UI."""
    result = effective_server_ai_settings()
    for capability in ("text", "audio"):
        key = f"{capability}_api_key"
        if result.get(key):
            result[key] = mask_plain_secret(str(result[key]))
        headers = result.get(f"{capability}_custom_headers") or {}
        result[f"{capability}_custom_headers"] = {
            name: mask_plain_secret(value) or "••••"
            for name, value in headers.items()
            if isinstance(name, str) and isinstance(value, str)
        }
    result["text_configured"] = text_config_present(result)
    result["audio_configured"] = audio_config_present(result)
    return result


def _apply(config: dict[str, Any]) -> None:
    settings = get_settings()
    settings.default_text_provider = str(config.get("text_provider") or "openai_compatible").lower()
    settings.default_text_base_url = str(config.get("text_base_url") or "").strip()
    settings.default_text_api_key = str(config.get("text_api_key") or "")
    settings.default_text_model = str(config.get("text_model") or "").strip()
    settings.default_text_json_mode = str(config.get("text_json_mode") or "auto").lower()
    settings.default_text_custom_headers = {
        str(name): str(value)
        for name, value in (config.get("text_custom_headers") or {}).items()
        if isinstance(name, str) and isinstance(value, str)
    }
    settings.default_audio_provider = str(
        config.get("audio_provider") or "openai_compatible_audio"
    ).lower()
    settings.default_audio_base_url = str(config.get("audio_base_url") or "").strip()
    settings.default_audio_api_key = str(config.get("audio_api_key") or "")
    settings.default_audio_model = str(config.get("audio_model") or "").strip()
    settings.default_audio_language = str(config.get("audio_language") or "").strip()
    settings.default_audio_custom_headers = {
        str(name): str(value)
        for name, value in (config.get("audio_custom_headers") or {}).items()
        if isinstance(name, str) and isinstance(value, str)
    }


def _decode_stored(stored: dict[str, Any]) -> dict[str, Any]:
    config = _defaults()
    for key in (
        "text_provider",
        "text_base_url",
        "text_model",
        "text_json_mode",
        "audio_provider",
        "audio_base_url",
        "audio_model",
        "audio_language",
    ):
        if key in stored:
            value = stored.get(key)
            config[key] = value.strip() if isinstance(value, str) else ""
    for capability in ("text", "audio"):
        token = stored.get(f"{capability}_api_key_encrypted")
        config[f"{capability}_api_key"] = decrypt_secret(token) if isinstance(token, str) else None
        encrypted_headers = stored.get(f"{capability}_custom_headers_encrypted")
        headers: dict[str, str] = {}
        if isinstance(encrypted_headers, dict):
            for name, value in encrypted_headers.items():
                if not isinstance(name, str) or not isinstance(value, str):
                    continue
                plain = decrypt_secret(value)
                if plain is not None:
                    headers[name] = plain
        config[f"{capability}_custom_headers"] = headers
    return config


def _encode_stored(config: dict[str, Any]) -> dict[str, Any]:
    stored: dict[str, Any] = {}
    for key in (
        "text_provider",
        "text_base_url",
        "text_model",
        "text_json_mode",
        "audio_provider",
        "audio_base_url",
        "audio_model",
        "audio_language",
    ):
        stored[key] = config.get(key) or ""
    for capability in ("text", "audio"):
        key = config.get(f"{capability}_api_key")
        stored[f"{capability}_api_key_encrypted"] = encrypt_secret(str(key)) if key else None
        headers = config.get(f"{capability}_custom_headers") or {}
        stored[f"{capability}_custom_headers_encrypted"] = {
            name: encrypt_secret(value)
            for name, value in headers.items()
            if isinstance(name, str) and isinstance(value, str) and value
        }
    return stored


async def load_server_ai_settings(db: AsyncSession) -> None:
    """Overlay persisted admin provider settings onto process Settings."""
    stored = await get_setting(db, SERVER_AI_SETTINGS_KEY, default=None)
    if not isinstance(stored, dict):
        return
    try:
        _apply(_decode_stored(stored))
        logger.info("Loaded server AI provider settings from app_settings")
    except Exception:  # noqa: BLE001 - never prevent startup for a bad optional config
        logger.exception("Could not load server AI provider settings; using environment defaults")


def _masked(value: str) -> bool:
    return any(mark in value for mark in ("•", "*", "…"))


def _headers(value: Any) -> dict[str, str]:
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise ValueError("Custom headers must be an object of string values")
    result: dict[str, str] = {}
    for name, header_value in value.items():
        if not isinstance(name, str) or not isinstance(header_value, str):
            raise ValueError("Custom headers must be an object of string values")
        result[name] = header_value
    return result


def _enum(value: Any, allowed: set[str], label: str) -> str:
    text = str(value or "").strip().lower()
    if text not in allowed:
        raise ValueError(f"Invalid {label}")
    return text


async def update_server_ai_settings(db: AsyncSession, payload: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("Settings payload must be an object")
    current = effective_server_ai_settings()
    updated = dict(current)

    for capability in ("text", "audio"):
        base_key = f"{capability}_base_url"
        saved_base = str(current.get(base_key) or "").rstrip("/")
        if base_key in payload:
            raw_base = payload.get(base_key)
            effective_base = validate_optional_base_url(
                raw_base if isinstance(raw_base, str) else ""
            )
        else:
            effective_base = str(current.get(base_key) or "")
        base_unchanged = str(effective_base or "").rstrip("/") == saved_base
        updated[base_key] = effective_base

        key_name = f"{capability}_api_key"
        if key_name in payload:
            candidate = payload.get(key_name)
            if candidate is None:
                pass
            elif not isinstance(candidate, str):
                raise ValueError(f"Invalid value for {key_name}")
            elif not candidate.strip():
                updated[key_name] = None
            elif _masked(candidate):
                if not base_unchanged:
                    updated[key_name] = None
            else:
                updated[key_name] = candidate.strip()
        elif not base_unchanged:
            updated[key_name] = None

        header_name = f"{capability}_custom_headers"
        saved_headers = current.get(header_name) or {}
        if header_name in payload:
            submitted = _headers(payload.get(header_name))
            headers: dict[str, str] = {}
            for name, value in submitted.items():
                if _masked(value):
                    if base_unchanged and name in saved_headers:
                        headers[name] = saved_headers[name]
                elif value:
                    headers[name] = value
            updated[header_name] = headers
        elif not base_unchanged:
            updated[header_name] = {}

    if "text_provider" in payload:
        updated["text_provider"] = _enum(
            payload.get("text_provider"), TEXT_PROVIDERS, "text provider"
        )
    if "audio_provider" in payload:
        updated["audio_provider"] = _enum(
            payload.get("audio_provider"), AUDIO_PROVIDERS, "audio provider"
        )
    if "text_json_mode" in payload:
        updated["text_json_mode"] = _enum(payload.get("text_json_mode"), JSON_MODES, "JSON mode")
    for key in ("text_model", "audio_model", "audio_language"):
        if key in payload:
            value = payload.get(key)
            updated[key] = "" if value is None else str(value).strip()

    await set_setting(db, SERVER_AI_SETTINGS_KEY, _encode_stored(updated))
    await db.flush()
    _apply(updated)
    return public_server_ai_settings()


def settings_for_admin_test(draft: dict[str, Any] | None) -> dict[str, Any]:
    config = effective_server_ai_settings()
    if not draft:
        return config
    if not isinstance(draft, dict):
        raise ValueError("Settings draft must be an object")
    for capability in ("text", "audio"):
        for suffix in ("provider", "base_url", "model", "json_mode", "language"):
            key = f"{capability}_{suffix}"
            if key not in draft:
                continue
            value = draft.get(key)
            if value is None:
                continue
            if isinstance(value, str) and not value.strip() and suffix == "base_url":
                config[key] = ""
            else:
                config[key] = str(value).strip() if suffix != "language" else str(value)
        base_key = f"{capability}_base_url"
        saved_base = str(effective_server_ai_settings().get(base_key) or "").rstrip("/")
        base_unchanged = str(config.get(base_key) or "").rstrip("/") == saved_base
        if f"{capability}_api_key" in draft:
            value = draft.get(f"{capability}_api_key")
            if isinstance(value, str) and not _masked(value):
                config[f"{capability}_api_key"] = value.strip() or None
            elif not base_unchanged:
                config[f"{capability}_api_key"] = None
        elif not base_unchanged:
            config[f"{capability}_api_key"] = None
        header_key = f"{capability}_custom_headers"
        saved_headers = effective_server_ai_settings().get(header_key) or {}
        if header_key in draft:
            submitted = _headers(draft.get(header_key))
            headers: dict[str, str] = {}
            for name, value in submitted.items():
                if _masked(value):
                    if base_unchanged and name in saved_headers:
                        headers[name] = saved_headers[name]
                else:
                    headers[name] = value
            config[header_key] = headers
        elif not base_unchanged:
            config[header_key] = {}
    return config
