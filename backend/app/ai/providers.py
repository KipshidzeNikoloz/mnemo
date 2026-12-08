"""Provider factories keyed by the canonical AI settings values."""
from __future__ import annotations

from typing import Any, Mapping

from app.ai.base import (
    AnthropicText,
    BaseAudioProvider,
    BaseTextProvider,
    OpenAICompatibleAudio,
    OpenAICompatibleText,
    WhisperCppNativeAudio,
)
from app.config import get_settings

TEXT_PROVIDERS = {"openai_compatible", "anthropic"}
AUDIO_PROVIDERS = {"openai_compatible_audio", "whisper_cpp"}
JSON_MODES = {"auto", "json_object", "prompt_only"}
REVIEW_MODES = {"auto_apply", "review_required"}


def build_text_provider(
    provider: str | None = None,
    *,
    base_url: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
    json_mode: str = "auto",
    custom_headers: dict[str, str] | None = None,
    timeout: float | None = None,
) -> BaseTextProvider:
    name = (provider or "openai_compatible").strip().lower()
    settings = get_settings()
    if timeout is None:
        timeout = settings.ai_http_timeout
    if name == "anthropic":
        return AnthropicText(
            base_url=base_url or None,
            api_key=api_key,
            model=model,
            custom_headers=custom_headers,
            timeout=timeout,
        )
    if name == "openai_compatible":
        return OpenAICompatibleText(
            base_url=base_url or "",
            api_key=api_key,
            model=model,
            json_mode=json_mode,
            custom_headers=custom_headers,
            timeout=timeout,
        )
    raise ValueError(f"Unsupported text provider: {provider}")


def build_audio_provider(
    provider: str | None = None,
    *,
    base_url: str | None = None,
    api_key: str | None = None,
    model: str | None = None,
    language: str | None = None,
    custom_headers: dict[str, str] | None = None,
    timeout: float | None = None,
) -> BaseAudioProvider:
    name = (provider or "openai_compatible_audio").strip().lower()
    settings = get_settings()
    if timeout is None:
        timeout = settings.ai_http_timeout
    if name == "openai_compatible_audio":
        return OpenAICompatibleAudio(
            base_url=base_url or "",
            api_key=api_key,
            model=model,
            custom_headers=custom_headers,
            timeout=timeout,
        )
    if name == "whisper_cpp":
        return WhisperCppNativeAudio(
            base_url=base_url or "",
            api_key=api_key,
            model=model,
            custom_headers=custom_headers,
            timeout=timeout,
        )
    raise ValueError(f"Unsupported audio provider: {provider}")


def text_provider_from_settings(
    settings: Mapping[str, Any], timeout: float | None = None
) -> BaseTextProvider:
    return build_text_provider(
        settings.get("text_provider"),
        base_url=settings.get("text_base_url"),
        api_key=settings.get("text_api_key"),
        model=settings.get("text_model"),
        json_mode=settings.get("text_json_mode") or "auto",
        custom_headers=settings.get("text_custom_headers") or {},
        timeout=timeout,
    )


def audio_provider_from_settings(
    settings: Mapping[str, Any], timeout: float | None = None
) -> BaseAudioProvider:
    return build_audio_provider(
        settings.get("audio_provider"),
        base_url=settings.get("audio_base_url"),
        api_key=settings.get("audio_api_key"),
        model=settings.get("audio_model"),
        language=settings.get("audio_language"),
        custom_headers=settings.get("audio_custom_headers") or {},
        timeout=timeout,
    )


def _valid_base_url(value: Any) -> bool:
    url = (value or "").strip()
    return url.startswith("http://") or url.startswith("https://")


def text_config_present(settings: Mapping[str, Any]) -> bool:
    provider = (settings.get("text_provider") or "").strip().lower()
    raw_base = (settings.get("text_base_url") or "").strip()
    base_ok = _valid_base_url(raw_base) or (provider == "anthropic" and not raw_base)
    return bool(provider in TEXT_PROVIDERS and base_ok and (settings.get("text_model") or "").strip())


def audio_config_present(settings: Mapping[str, Any]) -> bool:
    provider = (settings.get("audio_provider") or "").strip().lower()
    base_ok = _valid_base_url(settings.get("audio_base_url"))
    model_ok = bool((settings.get("audio_model") or "").strip()) or provider == "whisper_cpp"
    return bool(provider in AUDIO_PROVIDERS and base_ok and model_ok)
