"""AI settings: read/update canonical settings, connectivity test and model discovery."""
from __future__ import annotations

from typing import Any, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import validate_optional_base_url
from app.ai.providers import (
    AUDIO_PROVIDERS,
    TEXT_PROVIDERS,
    audio_provider_from_settings,
    build_audio_provider,
    build_text_provider,
    text_provider_from_settings,
)
from app.db.base import get_db
from app.db.models import User
from app.security.deps import get_current_user
from app.services.ai_settings_service import (
    api_key_for_base,
    public_settings,
    resolved_settings,
    settings_for_test,
    update_settings,
)

router = APIRouter(prefix="/settings/ai", tags=["ai-settings"])


class AISettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text_provider: str | None = None
    text_base_url: str | None = None
    text_api_key_encrypted: str | None = None
    text_api_key: str | None = None
    text_model: str | None = None
    text_json_mode: str | None = None
    text_custom_headers: dict[str, str] | None = None
    audio_provider: str | None = None
    audio_base_url: str | None = None
    audio_api_key_encrypted: str | None = None
    audio_api_key: str | None = None
    audio_model: str | None = None
    audio_language: str | None = None
    audio_custom_headers: dict[str, str] | None = None
    auto_transcribe: bool | None = None
    auto_title: bool | None = None
    auto_summary: bool | None = None
    auto_tags: bool | None = None
    review_mode: str | None = None


class AITestRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    capability: Literal["text", "audio"] | None = None
    kind: Literal["text", "audio"] | None = None
    settings: dict[str, Any] | None = None
    provider: str | None = None
    base_url: str | None = None
    api_key: str | None = None
    model: str | None = None
    json_mode: str | None = None
    language: str | None = None
    custom_headers: dict[str, str] | None = None


class AIModelsRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    kind: str | None = None
    base_url: str | None = None
    api_key: str | None = None
    custom_headers: dict[str, str] | None = None
    provider: str | None = None


@router.get("")
async def get_ai_settings(user: User = Depends(get_current_user)):
    return public_settings(user)


@router.put("")
async def put_ai_settings(
    payload: AISettingsUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    data = payload.model_dump(exclude_unset=True)
    try:
        result = await update_settings(db, user, data)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    await db.commit()
    return result


@router.post("/test")
async def test_ai_settings(
    payload: AITestRequest,
    user: User = Depends(get_current_user),
):
    capability = payload.capability or payload.kind or "text"
    draft = payload.settings
    if draft is None:
        draft = {}
        if payload.provider is not None:
            draft[f"{capability}_provider"] = payload.provider
        if payload.base_url is not None:
            draft[f"{capability}_base_url"] = payload.base_url
        if payload.model is not None:
            draft[f"{capability}_model"] = payload.model
        if payload.api_key is not None:
            draft[f"{capability}_api_key"] = payload.api_key
        if payload.custom_headers is not None:
            draft[f"{capability}_custom_headers"] = payload.custom_headers
        if capability == "text" and payload.json_mode is not None:
            draft["text_json_mode"] = payload.json_mode
        if capability == "audio" and payload.language is not None:
            draft["audio_language"] = payload.language
        if not draft:
            draft = None
    try:
        resolved = settings_for_test(user, capability, draft)
        if capability == "text":
            provider = text_provider_from_settings(resolved)
        else:
            provider = audio_provider_from_settings(resolved)
        return await provider.test()
    except ValueError as exc:
        return {
            "ok": False,
            "status": 0,
            "latency_ms": 0,
            "detail": str(exc) or "Invalid provider configuration",
            "models": [],
        }


@router.post("/models")
async def list_ai_models(
    payload: AIModelsRequest,
    user: User = Depends(get_current_user),
):
    saved = resolved_settings(user)
    capability = (payload.kind or "text").strip().lower()
    if capability not in {"text", "audio"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid model capability"
        )
    provider_name = (
        payload.provider or saved.get(f"{capability}_provider") or ""
    ).strip().lower()
    allowed = TEXT_PROVIDERS if capability == "text" else AUDIO_PROVIDERS
    if provider_name not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {capability} provider",
        )
    raw_base = (payload.base_url or "").strip() or saved.get(f"{capability}_base_url")
    try:
        base_url = validate_optional_base_url(raw_base or "")
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if not base_url and not (capability == "text" and provider_name == "anthropic"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Base URL is required"
        )
    api_key = payload.api_key
    if api_key is None or (isinstance(api_key, str) and any(mark in api_key for mark in "•*…")):
        api_key = api_key_for_base(user, capability, base_url)
    saved_base = (saved.get(f"{capability}_base_url") or "").strip().rstrip("/")
    base_unchanged = base_url.strip().rstrip("/") == saved_base
    saved_headers = saved.get(f"{capability}_custom_headers") or {}
    if payload.custom_headers is None:
        headers = dict(saved_headers) if base_unchanged else {}
    else:
        headers = {}
        for name, value in payload.custom_headers.items():
            if not isinstance(name, str) or not isinstance(value, str):
                continue
            if any(mark in value for mark in "•*…"):
                if base_unchanged and name in saved_headers:
                    headers[name] = saved_headers[name]
            else:
                headers[name] = value
    try:
        if capability == "audio":
            provider = build_audio_provider(
                provider_name,
                base_url=base_url,
                api_key=api_key,
                model=saved.get("audio_model"),
                language=saved.get("audio_language"),
                custom_headers=headers,
            )
        else:
            provider = build_text_provider(
                provider_name,
                base_url=base_url,
                api_key=api_key,
                model=saved.get("text_model"),
                json_mode=saved.get("text_json_mode") or "auto",
                custom_headers=headers,
            )
        models = await provider.list_models()
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"HTTP {exc.response.status_code}",
        ) from exc
    except Exception as exc:  # noqa: BLE001 - surfaced as a gateway error
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc) or "Model discovery failed"
        ) from exc
    return {"models": models}

