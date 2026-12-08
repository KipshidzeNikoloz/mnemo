"""Account registration, login and profile mutation helpers."""
from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db.models import RegistrationInvite, User
from app.security.password_reset import (
    hash_token,
    invalidate_password_reset_tokens,
)
from app.security.passwords import hash_password, needs_rehash, verify_password
from app.security.sessions import delete_other_sessions
from app.services.server_settings import get_setting, set_setting

USERNAME_PATTERN = r"^[A-Za-z0-9_]{3,30}$"
ALLOW_REGISTRATION_KEY = "allow_registration"
REGISTRATION_INVITE_TTL_DAYS = 7

# Stable key for the transaction-scoped advisory lock that serializes account
# creation, so two concurrent first registrations cannot both become admin.
_FIRST_USER_LOCK_KEY = 7_314_827_412_001


def serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "display_name": user.display_name,
        "is_admin": user.is_admin,
        "timezone": user.timezone,
        "default_location_name": user.default_location_name,
        "default_latitude": user.default_latitude,
        "default_longitude": user.default_longitude,
        "auto_attach_location": user.auto_attach_location,
        "telegram_linked": user.telegram_user_id is not None,
    }


def validate_timezone_name(name: str) -> str:
    value = name.strip()
    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError, KeyError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown timezone"
        ) from None
    return value


async def _conflict_check(db: AsyncSession, email: str, username: str) -> None:
    email_hit = await db.scalar(
        select(User.id).where(func.lower(User.email) == email.lower())
    )
    if email_hit is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Email already registered"
        )
    username_hit = await db.scalar(
        select(User.id).where(func.lower(User.username) == username.lower())
    )
    if username_hit is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Username already taken"
        )


async def _lock_registration(db: AsyncSession) -> None:
    """Serialize concurrent registrations for the duration of the transaction.

    PostgreSQL transaction-scoped advisory locks are released automatically on
    commit, rollback, or connection loss, so no explicit unlock is needed.
    """
    if db.get_bind().dialect.name != "postgresql":
        return
    await db.execute(
        text("SELECT pg_advisory_xact_lock(:key)"),
        {"key": _FIRST_USER_LOCK_KEY},
    )


async def registration_enabled(db: AsyncSession) -> bool:
    """Runtime registration toggle, falling back to the environment default."""
    value = await get_setting(db, ALLOW_REGISTRATION_KEY)
    if value is None:
        return bool(get_settings().allow_registration)
    return bool(value)


async def set_registration_enabled(db: AsyncSession, enabled: bool) -> None:
    await set_setting(db, ALLOW_REGISTRATION_KEY, bool(enabled))


async def _consume_registration_invite(
    db: AsyncSession, raw_token: str
) -> RegistrationInvite:
    token_hash = hash_token(raw_token)
    result = await db.execute(
        select(RegistrationInvite)
        .where(RegistrationInvite.token_hash == token_hash)
        .with_for_update()
    )
    invite = result.scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if (
        invite is None
        or invite.revoked_at is not None
        or invite.expires_at <= now
        or invite.uses_count >= invite.max_uses
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or expired registration invite",
        )
    invite.uses_count += 1
    await db.flush()
    return invite


async def create_registration_invite(
    db: AsyncSession,
    *,
    created_by: uuid.UUID,
    max_uses: int = 1,
    expires_in_days: int = REGISTRATION_INVITE_TTL_DAYS,
) -> tuple[RegistrationInvite, str]:
    raw = secrets.token_urlsafe(32)
    invite = RegistrationInvite(
        token_hash=hash_token(raw),
        created_by=created_by,
        max_uses=max_uses,
        uses_count=0,
        expires_at=datetime.now(timezone.utc) + timedelta(days=expires_in_days),
    )
    db.add(invite)
    await db.flush()
    return invite, raw


async def list_registration_invites(db: AsyncSession) -> list[RegistrationInvite]:
    result = await db.execute(
        select(RegistrationInvite).order_by(RegistrationInvite.created_at.desc())
    )
    return list(result.scalars())


async def revoke_registration_invite(
    db: AsyncSession, invite_id: uuid.UUID
) -> RegistrationInvite:
    result = await db.execute(
        select(RegistrationInvite)
        .where(RegistrationInvite.id == invite_id)
        .with_for_update()
    )
    invite = result.scalar_one_or_none()
    if invite is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found"
        )
    if invite.revoked_at is None:
        invite.revoked_at = datetime.now(timezone.utc)
        await db.flush()
    return invite


async def register_user(
    db: AsyncSession,
    *,
    email: str,
    username: str,
    password: str,
    display_name: str | None = None,
    invite_token: str | None = None,
) -> User:
    email = email.strip().lower()
    username = username.strip()

    # Hash before taking the lock so the serialized section contains only
    # database work and never the (slow) password hashing.
    password_hash = hash_password(password)

    await _lock_registration(db)
    user_count = await db.scalar(select(func.count()).select_from(User))
    first_user = not user_count
    if not first_user and not await registration_enabled(db):
        token = (invite_token or "").strip()
        if not token:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Registration is disabled; a valid invite is required",
            )
        await _consume_registration_invite(db, token)

    await _conflict_check(db, email, username)

    clean_display = (display_name or "").strip() or username
    user = User(
        email=email,
        username=username,
        display_name=clean_display[:160],
        password_hash=password_hash,
        is_admin=first_user,
        timezone="UTC",
        auto_attach_location=False,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email or username already registered",
        ) from None
    return user


async def authenticate_user(
    db: AsyncSession, identifier: str, password: str
) -> User:
    value = identifier.strip()
    result = await db.execute(
        select(User).where(
            (func.lower(User.email) == value.lower())
            | (func.lower(User.username) == value.lower())
        )
    )
    user = result.scalars().first()
    if user is None or not verify_password(user.password_hash, password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled",
        )
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
        await db.flush()
    return user


async def change_password(
    db: AsyncSession,
    user: User,
    *,
    current_password: str,
    new_password: str,
    keep_session_raw: str | None = None,
) -> None:
    if not verify_password(user.password_hash, current_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect",
        )
    user.password_hash = hash_password(new_password)
    await invalidate_password_reset_tokens(db, user.id)
    await delete_other_sessions(db, user.id, keep_raw=keep_session_raw)
    await db.flush()


async def update_profile(db: AsyncSession, user: User, payload: dict) -> User:
    for field, value in payload.items():
        if field == "display_name":
            if value is None:
                continue
            clean = value.strip()
            if not clean:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="display_name must not be empty",
                )
            user.display_name = clean[:160]
        elif field == "timezone":
            if value is None:
                continue
            user.timezone = validate_timezone_name(value)
        elif field == "default_location_name":
            user.default_location_name = value.strip() if value else None
        elif field == "default_latitude":
            user.default_latitude = value
        elif field == "default_longitude":
            user.default_longitude = value
        elif field == "auto_attach_location":
            if value is not None:
                user.auto_attach_location = value
    await db.flush()
    return user
