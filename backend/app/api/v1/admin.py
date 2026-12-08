"""Admin-only statistics, global settings and full backup download."""

from __future__ import annotations

import tempfile
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask
from starlette.responses import StreamingResponse

from app.config import get_settings
from app.db.base import get_db
from app.db.models import (
    Attachment,
    Comment,
    JobStatus,
    Note,
    ProcessingJob,
    Space,
    User,
)
from app.security.crypto import mask_plain_secret
from app.security.deps import get_current_user
from app.security.password_reset import create_password_reset_token
from app.security.sessions import delete_other_sessions
from app.services.admin_users_service import (
    admin_user_payload,
    frontend_link,
    guard_last_admin,
    invite_payload,
)
from app.services.admin_users_service import (
    delete_user as delete_user_account,
)
from app.services.auth_service import (
    REGISTRATION_INVITE_TTL_DAYS,
    create_registration_invite,
    list_registration_invites,
    registration_enabled,
    revoke_registration_invite,
    set_registration_enabled,
)
from app.services.backup_service import file_stream_yielder, write_backup_archive
from app.services.server_settings import get_setting, set_setting
from app.services.storage_service import _unlink_quietly

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminSettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    send_images_to_llm: bool | None = None
    allow_registration: bool | None = None


class AdminUserUpdate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    is_active: bool | None = None
    is_admin: bool | None = None


class AdminUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    username: str
    display_name: str
    is_admin: bool
    is_active: bool
    disabled_at: datetime | None
    telegram_linked: bool
    created_at: datetime


class RegistrationInviteCreate(BaseModel):
    model_config = ConfigDict(extra="ignore")

    max_uses: int = Field(default=1, ge=1, le=100)
    expires_in_days: int = Field(default=REGISTRATION_INVITE_TTL_DAYS, ge=1, le=90)


class RegistrationInviteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    created_by: uuid.UUID
    max_uses: int
    uses_count: int
    expires_at: datetime
    revoked_at: datetime | None
    created_at: datetime


class RegistrationInviteCreatedOut(RegistrationInviteOut):
    token: str
    link: str
    invite_url: str


class PasswordResetTokenOut(BaseModel):
    token: str
    link: str
    reset_url: str
    expires_at: datetime


async def get_current_admin(user: User = Depends(get_current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Administrator access required"
        )
    return user


async def _count(db: AsyncSession, model: type, *where) -> int:
    stmt = select(func.count()).select_from(model)
    if where:
        stmt = stmt.where(*where)
    return int(await db.scalar(stmt) or 0)


@router.get("/stats")
async def get_stats(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    storage_bytes = int(
        await db.scalar(select(func.coalesce(func.sum(Attachment.size_bytes), 0))) or 0
    )
    database_size_bytes: int | None = None
    try:
        size = await db.scalar(select(func.pg_database_size(func.current_database())))
        database_size_bytes = int(size) if size is not None else None
    except Exception:
        database_size_bytes = None
        await db.rollback()
    return {
        "users": await _count(db, User),
        "notes": await _count(db, Note),
        "attachments": await _count(db, Attachment),
        "comments": await _count(db, Comment),
        "spaces": await _count(db, Space),
        "pending_reviews": await _count(db, Note, Note.pending_suggestion.is_not(None)),
        "jobs_queued": await _count(db, ProcessingJob, ProcessingJob.status == JobStatus.queued),
        "jobs_running": await _count(db, ProcessingJob, ProcessingJob.status == JobStatus.running),
        "jobs_failed": await _count(db, ProcessingJob, ProcessingJob.status == JobStatus.failed),
        "storage_bytes": storage_bytes,
        "database_size_bytes": database_size_bytes,
    }


def _masked_key(value: str | None) -> str | None:
    key = (value or "").strip()
    if not key:
        return None
    return mask_plain_secret(key)


async def _settings_payload(db: AsyncSession) -> dict[str, Any]:
    config = get_settings()
    return {
        "send_images_to_llm": bool(await get_setting(db, "send_images_to_llm", default=False)),
        "allow_registration": await registration_enabled(db),
        "worker_concurrency": config.worker_concurrency,
        "default_text": {
            "provider": config.default_text_provider,
            "base_url": config.default_text_base_url,
            "model": config.default_text_model,
            "json_mode": config.default_text_json_mode,
            "api_key_masked": _masked_key(config.default_text_api_key),
        },
        "default_audio": {
            "provider": config.default_audio_provider,
            "base_url": config.default_audio_base_url,
            "model": config.default_audio_model,
            "api_key_masked": _masked_key(config.default_audio_api_key),
        },
    }


@router.get("/settings")
async def get_admin_settings(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await _settings_payload(db)


@router.put("/settings")
async def update_admin_settings(
    payload: AdminSettingsUpdate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    data = payload.model_dump(exclude_unset=True)
    changed = False
    if data.get("send_images_to_llm") is not None:
        await set_setting(db, "send_images_to_llm", bool(data["send_images_to_llm"]))
        changed = True
    if data.get("allow_registration") is not None:
        await set_registration_enabled(db, bool(data["allow_registration"]))
        changed = True
    if changed:
        await db.commit()
    return await _settings_payload(db)


@router.get("/users", response_model=list[AdminUserOut])
async def list_users(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    result = await db.execute(select(User).order_by(User.created_at.asc(), User.username.asc()))
    return [admin_user_payload(user) for user in result.scalars()]


@router.patch("/users/{user_id}", response_model=AdminUserOut)
async def update_user(
    user_id: uuid.UUID,
    payload: AdminUserUpdate,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    changes = payload.model_dump(exclude_unset=True, exclude_none=True)
    if changes.get("is_admin") is False or changes.get("is_active") is False:
        await guard_last_admin(db, target)

    if "is_admin" in changes:
        target.is_admin = bool(changes["is_admin"])
    if "is_active" in changes:
        active = bool(changes["is_active"])
        if not active and target.is_active:
            target.disabled_at = datetime.now(UTC)
            await delete_other_sessions(db, target.id)
        elif active and not target.is_active:
            target.disabled_at = None
        target.is_active = active

    await db.commit()
    await db.refresh(target)
    return admin_user_payload(target)


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: uuid.UUID,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return await delete_user_account(db, target)


@router.post(
    "/users/{user_id}/reset-password",
    response_model=PasswordResetTokenOut,
)
async def reset_user_password(
    user_id: uuid.UUID,
    request: Request,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    raw, token = await create_password_reset_token(db, target.id)
    await db.commit()
    link = frontend_link(request, f"/reset-password?token={raw}")
    return {
        "token": raw,
        "link": link,
        "reset_url": link,
        "expires_at": token.expires_at,
    }


@router.get("/invites", response_model=list[RegistrationInviteOut])
async def get_registration_invites(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    invites = await list_registration_invites(db)
    return [invite_payload(invite) for invite in invites]


@router.post(
    "/invites",
    response_model=RegistrationInviteCreatedOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_invite(
    request: Request,
    payload: RegistrationInviteCreate | None = None,
    admin: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    max_uses = payload.max_uses if payload is not None else 1
    expires_in_days = (
        payload.expires_in_days if payload is not None else REGISTRATION_INVITE_TTL_DAYS
    )
    invite, raw = await create_registration_invite(
        db,
        created_by=admin.id,
        max_uses=max_uses,
        expires_in_days=expires_in_days,
    )
    await db.commit()
    link = frontend_link(request, f"/register?invite_token={raw}")
    return {
        **invite_payload(invite),
        "token": raw,
        "link": link,
        "invite_url": link,
    }


@router.delete("/invites/{invite_id}", response_model=RegistrationInviteOut)
async def revoke_invite(
    invite_id: uuid.UUID,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    invite = await revoke_registration_invite(db, invite_id)
    await db.commit()
    return invite_payload(invite)


@router.get("/backup")
async def download_backup(
    _: User = Depends(get_current_admin),
) -> StreamingResponse:
    handle = tempfile.NamedTemporaryFile(delete=False, suffix=".zip")
    path = Path(handle.name)
    handle.close()
    try:
        await write_backup_archive(path)
    except Exception:
        _unlink_quietly(path)
        raise
    filename = f"journal-backup-{datetime.now(UTC).strftime('%Y%m%d-%H%M%S')}.zip"
    return StreamingResponse(
        file_stream_yielder(path),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        background=BackgroundTask(_unlink_quietly, path),
    )
