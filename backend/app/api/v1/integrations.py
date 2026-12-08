"""Web-facing Telegram account linking and per-user bot endpoints."""
from __future__ import annotations

import logging
import re
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.manager import bot_manager
from app.config import get_settings
from app.db.base import get_db
from app.db.models import User
from app.security.crypto import decrypt_secret, encrypt_secret, mask_secret
from app.security.deps import get_current_user
from app.security.sessions import hash_session_token

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/integrations/telegram", tags=["telegram"])

PAIR_CODE_TTL = timedelta(minutes=10)
BOT_USERNAME_TTL = timedelta(minutes=10)
BOT_USERNAME_CACHE_MAX = 128
BOT_API_TIMEOUT = 10.0
_BOT_TOKEN_RE = re.compile(r"^\d+:[A-Za-z0-9_-]{30,}$")

_bot_username_cache: dict[str, tuple[str, datetime]] = {}


def _drop_cached_bot_username(token: str | None) -> None:
    if token:
        _bot_username_cache.pop(hash_session_token(token), None)


def _prune_bot_username_cache(now: datetime) -> None:
    """Drop expired entries and enforce the hard size cap."""
    for key, (_username, cached_at) in list(_bot_username_cache.items()):
        if now - cached_at >= BOT_USERNAME_TTL:
            _bot_username_cache.pop(key, None)
    while len(_bot_username_cache) > BOT_USERNAME_CACHE_MAX:
        _bot_username_cache.pop(next(iter(_bot_username_cache)))


class BotTokenIn(BaseModel):
    model_config = ConfigDict(extra="ignore")

    token: str


def _validate_bot_token(token: str) -> str:
    token = (token or "").strip()
    if not token or _BOT_TOKEN_RE.fullmatch(token) is None:
        raise HTTPException(status_code=400, detail="Malformed bot token")
    return token


async def fetch_bot_username(token: str | None) -> str | None:
    """Return a bot's username via ``getMe``, cached per token for 10 minutes."""
    if not token:
        return None
    cache_key = hash_session_token(token)
    now = datetime.now(timezone.utc)
    cached = _bot_username_cache.get(cache_key)
    if cached is not None:
        if now - cached[1] < BOT_USERNAME_TTL:
            return cached[0]
        _bot_username_cache.pop(cache_key, None)

    try:
        async with httpx.AsyncClient(timeout=BOT_API_TIMEOUT) as client:
            response = await client.get(f"https://api.telegram.org/bot{token}/getMe")
            response.raise_for_status()
            payload = response.json()
        username = payload.get("result", {}).get("username")
        if not isinstance(username, str) or not username.strip():
            return None
        username = username.strip()
        _prune_bot_username_cache(now)
        while len(_bot_username_cache) >= BOT_USERNAME_CACHE_MAX:
            _bot_username_cache.pop(next(iter(_bot_username_cache)))
        _bot_username_cache[cache_key] = (username, now)
        return username
    except Exception as exc:
        logger.warning("Telegram getMe request failed (%s)", type(exc).__name__)
        return None


async def resolve_bot(user: User) -> tuple[str | None, str]:
    """Return the token the user should pair through and its source."""
    user_token = decrypt_secret(user.telegram_bot_token_encrypted)
    if user_token:
        return user_token, "user"
    server_token = get_settings().telegram_bot_token.strip()
    if server_token:
        return server_token, "server"
    return None, "none"


async def _status_payload(user: User) -> dict:
    token, source = await resolve_bot(user)
    username = await fetch_bot_username(token)
    if username is None and source == "user":
        username = user.telegram_bot_username
    return {
        "linked": user.telegram_user_id is not None,
        "telegram_username": user.telegram_username,
        "telegram_user_id": user.telegram_user_id,
        "active_space_id": user.telegram_active_space_id,
        "bot_source": source,
        "user_bot_configured": user.telegram_bot_token_hash is not None,
        "bot_token_masked": mask_secret(user.telegram_bot_token_encrypted),
        "bot_configured": token is not None,
        "bot_username": username,
    }


@router.get("")
async def telegram_integration(
    user: User = Depends(get_current_user),
) -> dict:
    return await _status_payload(user)


@router.put("/bot")
async def configure_user_bot(
    payload: BotTokenIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    token = _validate_bot_token(payload.token)
    token_hash = hash_session_token(token)

    server_token = get_settings().telegram_bot_token.strip()
    if server_token and token_hash == hash_session_token(server_token):
        raise HTTPException(
            status_code=409, detail="This token is already used by the server bot"
        )

    owner_id = (
        await db.execute(
            select(User.id).where(User.telegram_bot_token_hash == token_hash)
        )
    ).scalar_one_or_none()
    if owner_id is not None and owner_id != user.id:
        raise HTTPException(
            status_code=409, detail="This token is already used by another user"
        )

    username = await fetch_bot_username(token)
    if username is None:
        raise HTTPException(
            status_code=502, detail="Could not reach the Telegram Bot API"
        )

    changing_bot = user.telegram_bot_token_hash != token_hash
    previous_token = (
        decrypt_secret(user.telegram_bot_token_encrypted) if changing_bot else None
    )
    try:
        await bot_manager.start_user_bot(user.id, token, username)
    except Exception as exc:
        logger.warning(
            "Failed to start Telegram bot for %s (%s)",
            user.id,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=502, detail="Could not start the Telegram bot"
        ) from None

    if changing_bot:
        _drop_cached_bot_username(previous_token)
    user.telegram_bot_token_encrypted = encrypt_secret(token)
    user.telegram_bot_token_hash = token_hash
    user.telegram_bot_username = username
    if changing_bot:
        user.telegram_user_id = None
        user.telegram_chat_id = None
        user.telegram_username = None
        user.telegram_active_space_id = None
        user.telegram_pair_token_hash = None
        user.telegram_pair_expires_at = None
    await db.commit()

    return await _status_payload(user)


@router.delete("/bot")
async def remove_user_bot(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    _drop_cached_bot_username(decrypt_secret(user.telegram_bot_token_encrypted))
    user.telegram_bot_token_encrypted = None
    user.telegram_bot_token_hash = None
    user.telegram_bot_username = None
    user.telegram_user_id = None
    user.telegram_chat_id = None
    user.telegram_username = None
    user.telegram_active_space_id = None
    user.telegram_pair_token_hash = None
    user.telegram_pair_expires_at = None
    await db.commit()
    await bot_manager.stop_user_bot(user.id)
    return {"ok": True}


@router.post("/pair-code")
async def create_pair_code(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    token, _source = await resolve_bot(user)
    if token is None:
        raise HTTPException(status_code=400, detail="No Telegram bot is configured")

    bot_username = await fetch_bot_username(token)
    if bot_username is None:
        raise HTTPException(
            status_code=502, detail="Could not reach the Telegram Bot API"
        )

    code = secrets.token_urlsafe(24)
    expires_at = datetime.now(timezone.utc) + PAIR_CODE_TTL
    user.telegram_pair_token_hash = hash_session_token(code)
    user.telegram_pair_expires_at = expires_at
    await db.commit()
    return {
        "code": code,
        "expires_at": expires_at.isoformat(),
        "bot_username": bot_username,
        "deep_link": f"https://t.me/{bot_username}?start={code}",
    }


@router.delete("")
async def unlink_telegram(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    user.telegram_user_id = None
    user.telegram_chat_id = None
    user.telegram_username = None
    user.telegram_active_space_id = None
    user.telegram_pair_token_hash = None
    user.telegram_pair_expires_at = None
    await db.commit()
    return {"ok": True}
