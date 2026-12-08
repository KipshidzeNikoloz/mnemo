"""Admin-issued, single-use password reset tokens stored as SHA-256 hashes."""
from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import PasswordResetToken, User
from app.security.passwords import hash_password
from app.security.sessions import delete_other_sessions

RESET_TOKEN_TTL_HOURS = 24
_RESET_TOKEN_BYTES = 32


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.strip().encode("utf-8")).hexdigest()


async def invalidate_password_reset_tokens(
    db: AsyncSession, user_id: uuid.UUID
) -> None:
    await db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.user_id == user_id,
            PasswordResetToken.used_at.is_(None),
        )
    )


async def create_password_reset_token(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    ttl_hours: int = RESET_TOKEN_TTL_HOURS,
) -> tuple[str, PasswordResetToken]:
    """Issue a fresh reset token and discard any older unused tokens."""
    now = datetime.now(timezone.utc)
    await db.execute(
        delete(PasswordResetToken).where(PasswordResetToken.expires_at <= now)
    )
    await invalidate_password_reset_tokens(db, user_id)
    raw = secrets.token_urlsafe(_RESET_TOKEN_BYTES)
    token = PasswordResetToken(
        user_id=user_id,
        token_hash=hash_token(raw),
        expires_at=now + timedelta(hours=ttl_hours),
    )
    db.add(token)
    await db.flush()
    return raw, token


async def reset_password_with_token(
    db: AsyncSession, raw_token: str, new_password: str
) -> User:
    """Consume a reset token, set the password, and revoke every session."""
    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(PasswordResetToken)
        .where(
            PasswordResetToken.token_hash == hash_token(raw_token),
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.expires_at > now,
        )
        .with_for_update()
    )
    token = result.scalar_one_or_none()
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token",
        )

    user = await db.get(User, token.user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired password reset token",
        )

    user.password_hash = hash_password(new_password)
    token.used_at = now
    await db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.id != token.id,
        )
    )
    await delete_other_sessions(db, user.id)
    await db.flush()
    return user
