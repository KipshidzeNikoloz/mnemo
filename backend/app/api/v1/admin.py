"""Admin-only statistics, global settings and full backup download."""
from __future__ import annotations

import asyncio
import json
import os
import tempfile
import uuid
import zipfile
from datetime import date, datetime, time, timezone
from enum import Enum
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from starlette.background import BackgroundTask
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import StreamingResponse

from app.config import get_settings
from app.db.base import get_db, engine
from app.db.models import (
    AppSetting,
    Attachment,
    Comment,
    JobStatus,
    Note,
    NoteDateRef,
    NoteTag,
    ProcessingJob,
    RegistrationInvite,
    Space,
    SpaceMember,
    SpaceRole,
    Tag,
    User,
)
from app.security.crypto import encrypt_secret, mask_secret
from app.security.deps import get_current_user
from app.security.password_reset import create_password_reset_token
from app.security.sessions import delete_other_sessions
from app.services.auth_service import (
    REGISTRATION_INVITE_TTL_DAYS,
    create_registration_invite,
    list_registration_invites,
    registration_enabled,
    revoke_registration_invite,
    set_registration_enabled,
)
from app.services.server_settings import send_images_to_llm, set_setting
from app.services.storage_service import delete_storage_keys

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
        "jobs_running": await _count(
            db, ProcessingJob, ProcessingJob.status == JobStatus.running
        ),
        "jobs_failed": await _count(db, ProcessingJob, ProcessingJob.status == JobStatus.failed),
        "storage_bytes": storage_bytes,
        "database_size_bytes": database_size_bytes,
    }


def _masked_key(value: str | None) -> str | None:
    key = (value or "").strip()
    if not key:
        return None
    return mask_secret(encrypt_secret(key))


def _worker_concurrency() -> int:
    configured = getattr(get_settings(), "worker_concurrency", None)
    if configured is None:
        configured = os.getenv("WORKER_CONCURRENCY", "2")
    try:
        return int(configured)
    except (TypeError, ValueError):
        return 2


async def _settings_payload(db: AsyncSession) -> dict[str, Any]:
    config = get_settings()
    return {
        "send_images_to_llm": await send_images_to_llm(db),
        "allow_registration": await registration_enabled(db),
        "worker_concurrency": _worker_concurrency(),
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


def _frontend_link(request: Request, path: str) -> str:
    return f"{str(request.base_url).rstrip('/')}{path}"


def _admin_user_payload(user: User) -> dict[str, Any]:
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "display_name": user.display_name,
        "is_admin": user.is_admin,
        "is_active": user.is_active,
        "disabled_at": user.disabled_at,
        "telegram_linked": user.telegram_user_id is not None,
        "created_at": user.created_at,
    }


def _invite_payload(invite: RegistrationInvite) -> dict[str, Any]:
    return {
        "id": invite.id,
        "created_by": invite.created_by,
        "max_uses": invite.max_uses,
        "uses_count": invite.uses_count,
        "expires_at": invite.expires_at,
        "revoked_at": invite.revoked_at,
        "created_at": invite.created_at,
    }


async def _active_admin_count(
    db: AsyncSession, *, exclude_user_id: uuid.UUID | None = None
) -> int:
    stmt = (
        select(func.count())
        .select_from(User)
        .where(User.is_admin.is_(True), User.is_active.is_(True))
    )
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    return int(await db.scalar(stmt) or 0)


async def _guard_last_admin(db: AsyncSession, user: User) -> None:
    if not (user.is_admin and user.is_active):
        return
    if await _active_admin_count(db, exclude_user_id=user.id) == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the last active administrator",
        )


@router.get("/users", response_model=list[AdminUserOut])
async def list_users(
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    result = await db.execute(
        select(User).order_by(User.created_at.asc(), User.username.asc())
    )
    return [_admin_user_payload(user) for user in result.scalars()]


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
        await _guard_last_admin(db, target)

    if "is_admin" in changes:
        target.is_admin = bool(changes["is_admin"])
    if "is_active" in changes:
        active = bool(changes["is_active"])
        if not active and target.is_active:
            target.disabled_at = datetime.now(timezone.utc)
            await delete_other_sessions(db, target.id)
        elif active and not target.is_active:
            target.disabled_at = None
        target.is_active = active

    await db.commit()
    await db.refresh(target)
    return _admin_user_payload(target)


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: uuid.UUID,
    _: User = Depends(get_current_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    await _guard_last_admin(db, target)

    rows = await db.execute(
        select(Attachment.storage_key, Attachment.thumb_storage_key)
        .join(Note, Note.id == Attachment.note_id)
        .where(Note.author_id == target.id)
    )
    media_keys: list[str] = []
    for storage_key, thumb_storage_key in rows.all():
        media_keys.append(storage_key)
        if thumb_storage_key:
            media_keys.append(thumb_storage_key)

    replacement = await db.scalar(
        select(User.id)
        .where(
            User.is_admin.is_(True),
            User.is_active.is_(True),
            User.id != target.id,
        )
        .order_by(User.created_at.asc())
        .limit(1)
    )
    if replacement is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete the last active administrator",
        )
    # A space must never lose its last owner when that owner is deleted.
    target_owner_spaces = select(SpaceMember.space_id).where(
        SpaceMember.user_id == target.id,
        SpaceMember.role == SpaceRole.owner,
    )
    spaces_with_other_owner = select(SpaceMember.space_id).where(
        SpaceMember.user_id != target.id,
        SpaceMember.role == SpaceRole.owner,
    )
    sole_owner_space_ids = (
        await db.execute(target_owner_spaces.except_(spaces_with_other_owner))
    ).scalars().all()
    if sole_owner_space_ids:
        await db.execute(
            pg_insert(SpaceMember)
            .values(
                [
                    {
                        "space_id": space_id,
                        "user_id": replacement,
                        "role": SpaceRole.owner,
                    }
                    for space_id in sole_owner_space_ids
                ]
            )
            .on_conflict_do_update(
                index_elements=[SpaceMember.space_id, SpaceMember.user_id],
                set_={"role": SpaceRole.owner},
            )
        )

    # Preserve content other users own while dropping the deleted account's FK refs.
    await db.execute(
        update(Space)
        .where(Space.created_by == target.id)
        .values(created_by=replacement)
    )
    await db.execute(
        delete(RegistrationInvite).where(RegistrationInvite.created_by == target.id)
    )
    note_author = select(Note.author_id).where(Note.id == Attachment.note_id).scalar_subquery()
    await db.execute(
        update(Attachment)
        .where(
            Attachment.uploader_id == target.id,
            Attachment.note_id.in_(
                select(Note.id).where(Note.author_id != target.id)
            ),
        )
        .values(uploader_id=note_author)
    )
    await db.execute(delete(Note).where(Note.author_id == target.id))
    await db.execute(delete(User).where(User.id == target.id))
    await db.commit()
    await delete_storage_keys(media_keys)
    return {"ok": True}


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
    link = _frontend_link(request, f"/reset-password?token={raw}")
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
    return [_invite_payload(invite) for invite in invites]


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
        payload.expires_in_days
        if payload is not None
        else REGISTRATION_INVITE_TTL_DAYS
    )
    invite, raw = await create_registration_invite(
        db,
        created_by=admin.id,
        max_uses=max_uses,
        expires_in_days=expires_in_days,
    )
    await db.commit()
    link = _frontend_link(request, f"/register?invite_token={raw}")
    return {
        **_invite_payload(invite),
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
    return _invite_payload(invite)


def _jsonable(value: Any) -> Any:
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return value


async def _dump_rows(db: AsyncSession, model: type, *, exclude: set[str] | None = None) -> list:
    columns = [
        column
        for column in model.__table__.columns
        if column.name not in (exclude or set()) and column.computed is None
    ]
    result = await db.execute(select(*columns))
    return [
        {column.name: _jsonable(row._mapping[column.name]) for column in columns}
        for row in result
    ]

# Custom headers are stored encrypted under *_custom_headers_encrypted; legacy
# plaintext keys must never be included in an exported backup.
_PLAINTEXT_HEADER_KEYS = frozenset({"text_custom_headers", "audio_custom_headers"})


async def _dump_users(db: AsyncSession) -> list[dict[str, Any]]:
    rows = await _dump_rows(db, User, exclude={"password_hash"})
    for row in rows:
        ai_settings = row.get("ai_settings")
        if isinstance(ai_settings, dict):
            row["ai_settings"] = {
                key: value
                for key, value in ai_settings.items()
                if key not in _PLAINTEXT_HEADER_KEYS
            }
    return rows


async def _snapshot_rows() -> dict[str, list]:
    """Read every backed-up table inside one repeatable-read transaction.

    A dedicated session is used so the request's session (which has already
    served the auth lookup) cannot leak a different transaction snapshot into
    the backup.  Postgres otherwise defaults to READ COMMITTED, where each
    statement could observe a different point in time and foreign keys could
    point at rows written between statements.
    """
    execution_options: dict[str, Any] = {}
    if engine.dialect.name == "postgresql":
        execution_options["isolation_level"] = "REPEATABLE READ"
    bind = engine.execution_options(**execution_options) if execution_options else engine
    async with AsyncSession(bind=bind, expire_on_commit=False) as snapshot_db:
        async with snapshot_db.begin():
            return {
                "users": await _dump_users(snapshot_db),
                "spaces": await _dump_rows(snapshot_db, Space),
                "members": await _dump_rows(snapshot_db, SpaceMember),
                "notes": await _dump_rows(snapshot_db, Note),
                "note_date_refs": await _dump_rows(snapshot_db, NoteDateRef),
                "tags": await _dump_rows(snapshot_db, Tag),
                "note_tags": await _dump_rows(snapshot_db, NoteTag),
                "comments": await _dump_rows(snapshot_db, Comment),
                "attachments": await _dump_rows(snapshot_db, Attachment),
                "processing_jobs": await _dump_rows(snapshot_db, ProcessingJob),
                "app_settings": await _dump_rows(snapshot_db, AppSetting),
            }


def _build_backup_archive(destination: Path, data: dict[str, list], media_root: Path) -> None:
    """Write the zip on a worker thread; only filesystem I/O happens here."""
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(
            "data.json",
            json.dumps(data, ensure_ascii=False, default=str),
        )
        if media_root.is_dir():
            for path in sorted(media_root.rglob("*")):
                if path.is_file():
                    archive.write(path, f"media/{path.relative_to(media_root).as_posix()}")


async def _write_backup_archive(destination: Path) -> None:
    data = await _snapshot_rows()
    media_root = Path(get_settings().media_dir)
    await asyncio.to_thread(_build_backup_archive, destination, data, media_root)


def _unlink_quietly(path: Path) -> None:
    try:
        path.unlink()
    except OSError:
        pass


def _file_stream_yielder(path: Path):
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            yield chunk


@router.get("/backup")
async def download_backup(
    _: User = Depends(get_current_admin),
) -> StreamingResponse:
    handle = tempfile.NamedTemporaryFile(delete=False, suffix=".zip")
    path = Path(handle.name)
    handle.close()
    try:
        await _write_backup_archive(path)
    except Exception:
        _unlink_quietly(path)
        raise
    filename = f"journal-backup-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}.zip"
    return StreamingResponse(
        _file_stream_yielder(path),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        background=BackgroundTask(_unlink_quietly, path),
    )
