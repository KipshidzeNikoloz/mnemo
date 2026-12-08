"""Server-side opaque sessions stored as SHA-256 hashes; cookie auth for API and media."""
from __future__ import annotations

import hashlib
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db.models import Session, User

COOKIE_NAME = "journal_session"
SESSION_TTL_DAYS = 30
MAX_SESSIONS_PER_USER = 10
_SESSION_LIST_LIMIT = 50

logger = logging.getLogger(__name__)


def hash_session_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


async def prune_expired_sessions(
    db: AsyncSession, *, user_id: uuid.UUID | None = None
) -> int:
    stmt = delete(Session).where(Session.expires_at <= datetime.now(timezone.utc))
    if user_id is not None:
        stmt = stmt.where(Session.user_id == user_id)
    result = await db.execute(stmt)
    return int(result.rowcount or 0)


async def prune_expired_sessions_on_startup() -> None:
    """Best-effort cleanup of expired rows when the API process boots."""
    from app.db.base import SessionLocal

    try:
        async with SessionLocal() as db:
            await prune_expired_sessions(db)
            await db.commit()
    except Exception:  # noqa: BLE001 - startup must not fail because of cleanup
        logger.warning("Could not prune expired sessions on startup", exc_info=True)


async def _trim_user_sessions(
    db: AsyncSession, user_id: uuid.UUID, *, keep_hash: str | None = None
) -> None:
    """Keep at most ``MAX_SESSIONS_PER_USER`` sessions, dropping the oldest ones."""
    result = await db.execute(
        select(Session.token_hash)
        .where(Session.user_id == user_id)
        .order_by(Session.created_at.asc())
    )
    hashes = list(result.scalars())
    overflow = len(hashes) - MAX_SESSIONS_PER_USER
    if overflow <= 0:
        return
    candidates = [token_hash for token_hash in hashes if token_hash != keep_hash]
    stale = candidates[:overflow]
    if stale:
        await db.execute(delete(Session).where(Session.token_hash.in_(stale)))


async def create_session(db: AsyncSession, user_id: uuid.UUID) -> str:
    raw = secrets.token_urlsafe(32)
    db.add(
        Session(
            token_hash=hash_session_token(raw),
            user_id=user_id,
            expires_at=datetime.now(timezone.utc) + timedelta(days=SESSION_TTL_DAYS),
        )
    )
    await db.flush()
    await _trim_user_sessions(db, user_id, keep_hash=hash_session_token(raw))
    return raw


async def delete_session(db: AsyncSession, raw: str | None) -> None:
    if not raw:
        return
    await db.execute(
        delete(Session).where(Session.token_hash == hash_session_token(raw))
    )
    await db.flush()


async def delete_user_session(
    db: AsyncSession, user_id: uuid.UUID, token_hash: str
) -> bool:
    """Delete one of a user's sessions by its stored hash."""
    result = await db.execute(
        delete(Session).where(
            Session.user_id == user_id, Session.token_hash == token_hash
        )
    )
    return bool(result.rowcount)


async def delete_other_sessions(
    db: AsyncSession, user_id: uuid.UUID, keep_raw: str | None = None
) -> int:
    """Revoke a user's sessions, optionally retaining the current cookie's row."""
    stmt = delete(Session).where(Session.user_id == user_id)
    if keep_raw:
        stmt = stmt.where(Session.token_hash != hash_session_token(keep_raw))
    result = await db.execute(stmt)
    return int(result.rowcount or 0)


async def list_user_sessions(
    db: AsyncSession, user_id: uuid.UUID, *, keep_hash: str | None = None
) -> list[Session]:
    await prune_expired_sessions(db, user_id=user_id)
    await _trim_user_sessions(db, user_id, keep_hash=keep_hash)
    result = await db.execute(
        select(Session)
        .where(Session.user_id == user_id)
        .order_by(Session.created_at.desc())
        .limit(_SESSION_LIST_LIMIT)
    )
    return list(result.scalars())


async def user_for_token(db: AsyncSession, raw: str | None) -> Session | None:
    if not raw:
        return None
    result = await db.execute(
        select(Session)
        .join(User, User.id == Session.user_id)
        .where(
            Session.token_hash == hash_session_token(raw),
            Session.expires_at > datetime.now(timezone.utc),
            User.is_active.is_(True),
        )
    )
    return result.scalar_one_or_none()


def set_session_cookie(response: Response, raw: str, settings: Settings | None = None) -> None:
    settings = settings or get_settings()
    response.set_cookie(
        key=COOKIE_NAME,
        value=raw,
        max_age=SESSION_TTL_DAYS * 24 * 3600,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response, settings: Settings | None = None) -> None:
    settings = settings or get_settings()
    response.delete_cookie(
        key=COOKIE_NAME,
        path="/",
        secure=settings.cookie_secure,
        samesite="lax",
        httponly=True,
    )
