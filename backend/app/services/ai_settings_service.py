"""Canonical merge/update logic for per-user AI settings."""
from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import validate_optional_base_url
from app.ai.providers import (
    AUDIO_PROVIDERS,
    JSON_MODES,
    REVIEW_MODES,
    TEXT_PROVIDERS,
    audio_config_present,
    text_config_present,
)
from app.config import get_settings
from app.db.models import User
from app.security.crypto import decrypt_secret, encrypt_secret, mask_secret

AI_SETTING_KEYS = (
    "text_provider",
    "text_base_url",
    "text_api_key_encrypted",
    "text_model",
    "text_json_mode",
    "text_custom_headers_encrypted",
    "audio_provider",
    "audio_base_url",
    "audio_api_key_encrypted",
    "audio_model",
    "audio_language",
    "audio_custom_headers_encrypted",
    "auto_transcribe",
    "auto_title",
    "auto_summary",
    "auto_tags",
    "review_mode",
)

BOOL_KEYS = ("auto_transcribe", "auto_title", "auto_summary", "auto_tags")
SECRET_KEYS = ("text_api_key_encrypted", "audio_api_key_encrypted")
HEADER_KEYS = ("text_custom_headers", "audio_custom_headers")
ENCRYPTED_HEADER_KEYS = ("text_custom_headers_encrypted", "audio_custom_headers_encrypted")
URL_KEYS = ("text_base_url", "audio_base_url")


def _mask_placeholder() -> tuple[str, ...]:
    return ("•", "*", "…")


def _is_masked(value: str) -> bool:
    return any(char in value for char in _mask_placeholder())


def _global_defaults() -> dict[str, Any]:
    settings = get_settings()
    return {
        "text_provider": (settings.default_text_provider or "openai_compatible").lower(),
        "text_base_url": (settings.default_text_base_url or "").strip(),
        "text_api_key_encrypted": None,
        "text_model": (settings.default_text_model or "").strip(),
        "text_json_mode": (settings.default_text_json_mode or "auto").lower(),
        "text_custom_headers_encrypted": {},
        "audio_provider": (settings.default_audio_provider or "openai_compatible_audio").lower(),
        "audio_base_url": (settings.default_audio_base_url or "").strip(),
        "audio_api_key_encrypted": None,
        "audio_model": (settings.default_audio_model or "").strip(),
        "audio_language": "",
        "audio_custom_headers_encrypted": {},
        "auto_transcribe": False,
        "auto_title": True,
        "auto_summary": True,
        "auto_tags": True,
        "review_mode": "review_required",
    }


def _global_api_key(capability: str) -> str | None:
    settings = get_settings()
    if capability == "text":
        return (settings.default_text_api_key or "").strip() or None
    return (settings.default_audio_api_key or "").strip() or None


def _normalized_base(value: Any) -> str:
    return str(value or "").strip().rstrip("/")


def _global_api_key_for_base(base_url: Any, capability: str) -> str | None:
    """A server-wide key is only valid for its configured default endpoint."""
    settings = get_settings()
    default_base = getattr(settings, f"default_{capability}_base_url", "")
    if _normalized_base(base_url) != _normalized_base(default_base):
        return None
    return _global_api_key(capability)


def _stored_settings(user: User) -> dict[str, Any]:
    stored = dict(user.ai_settings or {})
    base = _global_defaults()
    for key in AI_SETTING_KEYS:
        if key in stored:
            base[key] = stored[key]
    for key in ENCRYPTED_HEADER_KEYS:
        value = base.get(key)
        base[key] = dict(value) if isinstance(value, dict) else {}
    # Legacy plaintext headers stay readable until the next save re-encrypts them.
    for key in HEADER_KEYS:
        value = stored.get(key)
        if isinstance(value, dict):
            base[key] = dict(value)
    return base


def _decrypt_headers(settings: dict[str, Any], capability: str) -> dict[str, str]:
    encrypted = settings.get(f"{capability}_custom_headers_encrypted")
    if isinstance(encrypted, dict) and encrypted:
        result: dict[str, str] = {}
        for name, token in encrypted.items():
            if not isinstance(name, str) or not isinstance(token, str):
                continue
            plain = decrypt_secret(token)
            if plain is not None:
                result[name] = plain
        return result
    legacy = settings.get(f"{capability}_custom_headers")
    if isinstance(legacy, dict):
        return {
            name: value
            for name, value in legacy.items()
            if isinstance(name, str) and isinstance(value, str)
        }
    return {}


def _encrypt_headers(headers: dict[str, str]) -> dict[str, str]:
    result: dict[str, str] = {}
    for name, value in headers.items():
        if not isinstance(name, str) or not isinstance(value, str):
            continue
        token = encrypt_secret(value)
        if token:
            result[name] = token
    return result


def _plain_for(settings: dict[str, Any], capability: str, base_url: Any) -> str | None:
    encrypted = settings.get(f"{capability}_api_key_encrypted")
    plain = decrypt_secret(encrypted) if isinstance(encrypted, str) else None
    if plain:
        return plain
    return _global_api_key_for_base(base_url, capability)


def api_key_for_base(user: User, capability: str, base_url: Any) -> str | None:
    """Effective key for a URL: a saved user key, or a global key on its own URL."""
    return _plain_for(_stored_settings(user), capability, base_url)


def resolved_settings(user: User) -> dict[str, Any]:
    """Merge stored per-user values over global defaults, exposing decrypted headers."""
    stored = _stored_settings(user)
    defaults = _global_defaults()
    result: dict[str, Any] = {}
    for key in AI_SETTING_KEYS:
        if key in ENCRYPTED_HEADER_KEYS:
            continue
        value = stored.get(key)
        if key in SECRET_KEYS:
            result[key] = value if isinstance(value, str) and value else None
            continue
        if key in BOOL_KEYS:
            result[key] = bool(value)
            continue
        if isinstance(value, str):
            result[key] = value.strip()
        elif value is None:
            result[key] = ""
        else:
            result[key] = value
    # Fill every field that is empty from the global defaults.
    for key in AI_SETTING_KEYS:
        if key in SECRET_KEYS or key in BOOL_KEYS or key in ENCRYPTED_HEADER_KEYS:
            continue
        if result.get(key) in (None, "", {}):
            result[key] = defaults[key]
    if not result.get("text_provider"):
        result["text_provider"] = defaults["text_provider"]
    if not result.get("audio_provider"):
        result["audio_provider"] = defaults["audio_provider"]
    if result.get("text_json_mode") not in JSON_MODES:
        result["text_json_mode"] = defaults["text_json_mode"]
    if result.get("review_mode") not in REVIEW_MODES:
        result["review_mode"] = defaults["review_mode"]
    for capability in ("text", "audio"):
        result[f"{capability}_custom_headers"] = _decrypt_headers(stored, capability)
    result["text_api_key"] = _plain_for(stored, "text", result.get("text_base_url"))
    result["audio_api_key"] = _plain_for(stored, "audio", result.get("audio_base_url"))
    return result


def _masked_plain(plain: str | None) -> str | None:
    if not plain:
        return None
    return mask_secret(encrypt_secret(plain))


def _masked_headers(headers: dict[str, str]) -> dict[str, str]:
    return {
        name: _masked_plain(value) or "••••"
        for name, value in headers.items()
        if isinstance(name, str) and isinstance(value, str)
    }


def public_settings(user: User) -> dict[str, Any]:
    """Effective settings for the UI; secrets and custom headers stay masked."""
    resolved = resolved_settings(user)
    for capability in ("text", "audio"):
        # Only advertise a key that is actually valid for the effective endpoint.
        masked = _masked_plain(resolved.get(f"{capability}_api_key"))
        resolved[f"{capability}_api_key_encrypted"] = masked
        resolved[f"{capability}_api_key"] = masked
        resolved[f"{capability}_custom_headers"] = _masked_headers(
            resolved.get(f"{capability}_custom_headers") or {}
        )
    resolved["text_configured"] = text_config_present(resolved)
    resolved["audio_configured"] = audio_config_present(resolved)
    return resolved


def _validate_enum(value: Any, allowed: set[str], field: str) -> str:
    text = str(value or "").strip().lower()
    if text not in allowed:
        raise ValueError(f"Invalid {field}")
    return text


def _validate_headers(value: Any) -> dict[str, str]:
    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise ValueError("Custom headers must be an object of string values")
    result: dict[str, str] = {}
    for key, header_value in value.items():
        if not isinstance(key, str) or not isinstance(header_value, str):
            raise ValueError("Custom headers must be an object of string values")
        result[key] = header_value
    return result


def _coerce_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "on"}
    return bool(value)


async def update_settings(db: AsyncSession, user: User, payload: dict[str, Any]) -> dict[str, Any]:
    """Validate and persist canonical settings; preserve secrets on placeholders."""
    if not isinstance(payload, dict):
        raise ValueError("Settings payload must be an object")
    current = _stored_settings(user)
    updated = dict(current)

    # Accept the friendlier aliases as well as the canonical encrypted key names.
    for capability in ("text", "audio"):
        plain_alias = f"{capability}_api_key"
        if plain_alias in payload:
            payload = dict(payload)
            payload[f"{capability}_api_key_encrypted"] = payload[plain_alias]

    for capability in ("text", "audio"):
        base_key = f"{capability}_base_url"
        saved_base = current.get(base_key)
        if base_key in payload:
            submitted_base = payload.get(base_key)
            effective_base = validate_optional_base_url(
                submitted_base if isinstance(submitted_base, str) else ""
            )
        else:
            effective_base = saved_base
        base_unchanged = _normalized_base(effective_base) == _normalized_base(saved_base)
        header_key = f"{capability}_custom_headers"
        saved_headers = _decrypt_headers(current, capability)
        if header_key in payload:
            submitted = _validate_headers(payload[header_key])
            headers = {}
            for name, value in submitted.items():
                if _is_masked(value):
                    if base_unchanged and name in saved_headers:
                        headers[name] = saved_headers[name]
                else:
                    headers[name] = value
        elif base_unchanged:
            headers = saved_headers
        else:
            headers = {}
        updated[f"{capability}_custom_headers_encrypted"] = _encrypt_headers(headers)
        updated.pop(header_key, None)

    for key in AI_SETTING_KEYS:
        if key in ENCRYPTED_HEADER_KEYS or key not in payload:
            continue
        value = payload[key]
        if key in SECRET_KEYS:
            saved = current.get(key)
            if value is None:
                continue
            if isinstance(value, str):
                candidate = value.strip()
                if not candidate:
                    updated[key] = None
                elif _is_masked(candidate):
                    updated[key] = saved if isinstance(saved, str) and saved else None
                else:
                    updated[key] = encrypt_secret(candidate)
            else:
                raise ValueError(f"Invalid value for {key}")
            continue
        if key in BOOL_KEYS:
            updated[key] = _coerce_bool(value)
            continue
        if key in URL_KEYS:
            updated[key] = validate_optional_base_url(value if isinstance(value, str) else "")
            continue
        if key == "text_provider":
            updated[key] = _validate_enum(value, TEXT_PROVIDERS, "text provider")
            continue
        if key == "audio_provider":
            updated[key] = _validate_enum(value, AUDIO_PROVIDERS, "audio provider")
            continue
        if key == "text_json_mode":
            updated[key] = _validate_enum(value, JSON_MODES, "JSON mode")
            continue
        if key == "review_mode":
            updated[key] = _validate_enum(value, REVIEW_MODES, "review mode")
            continue
        if isinstance(value, str):
            updated[key] = value.strip()
        elif value is None:
            updated[key] = ""
        else:
            updated[key] = value

    for key in AI_SETTING_KEYS:
        updated.setdefault(key, current.get(key))
    for header_key in HEADER_KEYS:
        updated.pop(header_key, None)
    user.ai_settings = updated
    await db.flush()
    return public_settings(user)


def _draft_key_provided(draft: dict[str, Any], capability: str) -> bool:
    for name in (f"{capability}_api_key", f"{capability}_api_key_encrypted"):
        value = draft.get(name)
        if isinstance(value, str):
            candidate = value.strip()
            if candidate and not _is_masked(candidate):
                return True
    return False


def draft_settings(user: User, draft: dict[str, Any] | None) -> dict[str, Any]:
    """Overlay a test draft; masked headers keep saved values only on the saved URL."""
    resolved = resolved_settings(user)
    if not draft:
        return resolved
    if not isinstance(draft, dict):
        raise ValueError("Settings draft must be an object")
    stored = _stored_settings(user)
    for capability in ("text", "audio"):
        for suffix in ("provider", "base_url", "model", "json_mode", "language"):
            key = f"{capability}_{suffix}"
            if key not in draft:
                continue
            value = draft.get(key)
            if value is None:
                continue
            if isinstance(value, str) and not value.strip():
                if suffix == "base_url":
                    resolved[key] = ""
                continue
            resolved[key] = str(value).strip() if suffix != "language" else str(value)
        base_key = f"{capability}_base_url"
        saved_base = stored.get(base_key)
        base_unchanged = _normalized_base(draft.get(base_key, saved_base)) == _normalized_base(
            saved_base
        )
        header_key = f"{capability}_custom_headers"
        saved_headers = _decrypt_headers(stored, capability)
        if header_key in draft:
            submitted = _validate_headers(draft[header_key])
            headers = {}
            for name, value in submitted.items():
                if _is_masked(value):
                    if base_unchanged and name in saved_headers:
                        headers[name] = saved_headers[name]
                else:
                    headers[name] = value
            resolved[header_key] = headers
        elif not base_unchanged:
            resolved[header_key] = {}
        if f"{capability}_api_key" in draft or f"{capability}_api_key_encrypted" in draft:
            value = draft.get(f"{capability}_api_key", draft.get(f"{capability}_api_key_encrypted"))
            if isinstance(value, str) and not _is_masked(value.strip()):
                resolved[f"{capability}_api_key"] = value.strip() or None
    for capability in ("text", "audio"):
        if _draft_key_provided(draft, capability):
            continue
        saved = stored.get(f"{capability}_api_key_encrypted")
        if isinstance(saved, str) and decrypt_secret(saved):
            # A user-saved encrypted key is valid for any URL.
            continue
        # A global key must not follow a draft base URL override.
        resolved[f"{capability}_api_key"] = _global_api_key_for_base(
            resolved.get(f"{capability}_base_url"), capability
        )
    return resolved


def settings_for_test(user: User, capability: str, draft: dict[str, Any] | None) -> dict[str, Any]:
    if capability not in {"text", "audio"}:
        raise ValueError("Capability must be 'text' or 'audio'")
    resolved = draft_settings(user, draft)
    if capability == "text":
        resolved["text_provider"] = _validate_enum(
            resolved.get("text_provider"), TEXT_PROVIDERS, "text provider"
        )
        resolved["text_base_url"] = validate_optional_base_url(
            resolved.get("text_base_url") or ""
        )
        resolved["text_json_mode"] = _validate_enum(
            resolved.get("text_json_mode") or "auto", JSON_MODES, "JSON mode"
        )
    else:
        resolved["audio_provider"] = _validate_enum(
            resolved.get("audio_provider"), AUDIO_PROVIDERS, "audio provider"
        )
        resolved["audio_base_url"] = validate_optional_base_url(
            resolved.get("audio_base_url") or ""
        )
    return resolved
