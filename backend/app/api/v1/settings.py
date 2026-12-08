"""Per-user AI preferences. Provider configuration is admin-only under /admin/ai."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import User
from app.security.deps import get_current_user
from app.services.ai_settings_service import public_settings, update_settings

router = APIRouter(prefix="/settings/ai", tags=["ai-settings"])


class AISettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    auto_transcribe: bool | None = None
    auto_title: bool | None = None
    auto_summary: bool | None = None
    auto_tags: bool | None = None
    review_mode: str | None = None
    custom_prompt: str | None = None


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
