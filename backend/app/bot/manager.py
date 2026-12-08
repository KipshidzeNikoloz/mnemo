"""Owns every Telegram poller: the optional server bot plus per-user bots."""
from __future__ import annotations

import asyncio
import logging
import re
import uuid

from sqlalchemy import select
from telegram.ext import Application

from app.bot.handlers import register_handlers
from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import User
from app.security.crypto import decrypt_secret

logger = logging.getLogger(__name__)

_TOKEN_IN_URL_RE = re.compile(r"bot[0-9]+:[A-Za-z0-9_-]+")
_REDACTED_TOKEN = "bot<redacted>"


def redact_bot_token(value: str) -> str:
    """Strip Telegram bot tokens (e.g. from exception URLs) before logging."""
    return _TOKEN_IN_URL_RE.sub(_REDACTED_TOKEN, value)


async def _shutdown(application: Application) -> None:
    """Stop an application, tolerating partially started instances."""
    updater = application.updater
    if updater is not None and updater.running:
        try:
            await updater.stop()
        except Exception as exc:
            logger.warning(
                "Failed stopping Telegram updater (%s)",
                redact_bot_token(str(exc)),
            )
    if application.running:
        try:
            await application.stop()
        except Exception as exc:
            logger.warning(
                "Failed stopping Telegram application (%s)",
                redact_bot_token(str(exc)),
            )
    try:
        await application.shutdown()
    except Exception as exc:
        logger.warning(
            "Failed shutting down Telegram application (%s)",
            redact_bot_token(str(exc)),
        )


class BotManager:
    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._apps: dict[uuid.UUID | None, Application] = {}
        self._tokens: dict[uuid.UUID | None, str] = {}

    async def start_user_bot(
        self,
        user_id: uuid.UUID | None,
        token: str,
        username: str | None = None,
    ) -> None:
        """Start polling as ``user_id`` (``None`` for the server bot)."""
        async with self._lock:
            if user_id in self._apps and self._tokens.get(user_id) == token:
                logger.info(
                    "Telegram bot already running for %s",
                    username or user_id or "server",
                )
                return

            application = Application.builder().token(token).build()
            application.bot_data["owner_user_id"] = user_id
            register_handlers(application)

            try:
                await application.initialize()
                await application.start()
                if application.updater is not None:
                    await application.updater.start_polling()
            except BaseException:
                await _shutdown(application)
                raise

            previous = self._apps.pop(user_id, None)
            self._tokens.pop(user_id, None)
            if previous is not None:
                await _shutdown(previous)
            self._apps[user_id] = application
            self._tokens[user_id] = token

        logger.info(
            "Telegram bot started for %s",
            username or user_id or "server",
        )

    async def stop_user_bot(self, user_id: uuid.UUID | None) -> None:
        async with self._lock:
            self._tokens.pop(user_id, None)
            application = self._apps.pop(user_id, None)
            if application is not None:
                await _shutdown(application)

    async def start_all(self) -> None:
        """Start the server bot (if configured) and every user-owned bot."""
        server_token = get_settings().telegram_bot_token.strip()
        if server_token:
            try:
                await self.start_user_bot(None, server_token)
            except Exception as exc:
                logger.error(
                    "Failed to start the server Telegram bot (%s)",
                    redact_bot_token(str(exc)),
                )

        async with SessionLocal() as db:
            rows = (
                await db.execute(
                    select(User.id, User.telegram_bot_token_encrypted).where(
                        User.telegram_bot_token_encrypted.is_not(None)
                    )
                )
            ).all()

        for user_id, encrypted in rows:
            token = decrypt_secret(encrypted)
            if not token:
                logger.warning(
                    "Skipping Telegram bot for %s: unreadable token", user_id
                )
                continue
            try:
                await self.start_user_bot(user_id, token)
            except Exception as exc:
                logger.error(
                    "Failed to start Telegram bot for %s (%s)",
                    user_id,
                    redact_bot_token(str(exc)),
                )

    async def shutdown_all(self) -> None:
        async with self._lock:
            applications = list(self._apps.values())
            self._apps.clear()
            self._tokens.clear()
        for application in applications:
            try:
                await _shutdown(application)
            except Exception as exc:
                logger.warning(
                    "Failed shutting down a Telegram bot (%s)",
                    redact_bot_token(str(exc)),
                )


bot_manager = BotManager()
