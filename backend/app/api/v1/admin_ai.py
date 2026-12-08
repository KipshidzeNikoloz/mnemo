"""Admin-only server AI provider configuration and diagnostics."""

from __future__ import annotations

from typing import Any, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import validate_optional_base_url
from app.ai.providers import (
    AUDIO_PROVIDERS,
    JSON_MODES,
    TEXT_PROVIDERS,
    audio_provider_from_settings,
    build_audio_provider,
    build_text_provider,
    text_provider_from_settings,
)
from app.api.v1.admin import get_current_admin
from app.db.base import get_db
from app.db.models import User
from app.services.server_ai_settings import (
    public_server_ai_settings,
    settings_for_admin_test,
    update_server_ai_settings,
)

router = APIRouter(prefix="/admin/ai", tags=["admin-ai"])


class ServerAIUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    text_provider: str | None = None
    text_base_url: str | None = None
    text_api_key: str | None = None
    text_model: str | None = None
    text_json_mode: str | None = None
    text_custom_headers: dict[str, str] | None = None
    audio_provider: str | None = None
    audio_base_url: str | None = None
    audio_api_key: str | None = None
    audio_model: str | None = None
    audio_language: str | None = None
    audio_custom_headers: dict[str, str] | None = None


class ServerAITestRequest(BaseModel):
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


class ServerAIModelsRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    kind: str | None = None
    base_url: str | None = None
    api_key: str | None = None
    custom_headers: dict[str, str] | None = None
    provider: str | None = None


def _request_draft(payload: ServerAITestRequest, capability: str) -> dict[str, Any] | None:
    if payload.settings is not None:
        return payload.settings
    draft: dict[str, Any] = {}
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
    return draft or None


@router.get("")
async def get_server_ai_settings(_: User = Depends(get_current_admin)):
    return public_server_ai_settings()


@router.put("")
async def put_server_ai_settings(
    payload: ServerAIUpdate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
):
    data = payload.model_dump(exclude_unset=True)
    try:
        result = await update_server_ai_settings(db, data)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    await db.commit()
    return result


@router.post("/test")
async def test_server_ai_settings(
    payload: ServerAITestRequest,
    _: User = Depends(get_current_admin),
):
    capability = payload.capability or payload.kind or "text"
    try:
        resolved = settings_for_admin_test(_request_draft(payload, capability))
        if capability == "text":
            resolved["text_provider"] = str(resolved.get("text_provider") or "").lower()
            if resolved["text_provider"] not in TEXT_PROVIDERS:
                raise ValueError("Invalid text provider")
            resolved["text_base_url"] = validate_optional_base_url(
                resolved.get("text_base_url") or ""
            )
            resolved["text_json_mode"] = str(resolved.get("text_json_mode") or "auto").lower()
            if resolved["text_json_mode"] not in JSON_MODES:
                raise ValueError("Invalid JSON mode")
            provider = text_provider_from_settings(resolved)
        else:
            resolved["audio_provider"] = str(resolved.get("audio_provider") or "").lower()
            if resolved["audio_provider"] not in AUDIO_PROVIDERS:
                raise ValueError("Invalid audio provider")
            resolved["audio_base_url"] = validate_optional_base_url(
                resolved.get("audio_base_url") or ""
            )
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
async def list_server_ai_models(
    payload: ServerAIModelsRequest,
    _: User = Depends(get_current_admin),
):
    capability = (payload.kind or "text").strip().lower()
    if capability not in {"text", "audio"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid model capability"
        )
    draft: dict[str, Any] = {}
    if payload.provider is not None:
        draft[f"{capability}_provider"] = payload.provider
    if payload.base_url is not None:
        draft[f"{capability}_base_url"] = payload.base_url
    if payload.api_key is not None:
        draft[f"{capability}_api_key"] = payload.api_key
    if payload.custom_headers is not None:
        draft[f"{capability}_custom_headers"] = payload.custom_headers
    try:
        resolved = settings_for_admin_test(draft or None)
        provider_name = str(resolved.get(f"{capability}_provider") or "").lower()
        allowed = TEXT_PROVIDERS if capability == "text" else AUDIO_PROVIDERS
        if provider_name not in allowed:
            raise ValueError(f"Invalid {capability} provider")
        base_url = validate_optional_base_url(resolved.get(f"{capability}_base_url") or "")
        if not base_url and not (capability == "text" and provider_name == "anthropic"):
            raise ValueError("Base URL is required")
        if capability == "audio":
            provider = build_audio_provider(
                provider_name,
                base_url=base_url,
                api_key=resolved.get("audio_api_key"),
                model=resolved.get("audio_model"),
                custom_headers=resolved.get("audio_custom_headers") or {},
            )
        else:
            provider = build_text_provider(
                provider_name,
                base_url=base_url,
                api_key=resolved.get("text_api_key"),
                model=resolved.get("text_model"),
                json_mode=resolved.get("text_json_mode") or "auto",
                custom_headers=resolved.get("text_custom_headers") or {},
            )
        models = await provider.list_models()
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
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
