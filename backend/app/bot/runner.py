"""Telegram bot lifecycle owned by the FastAPI lifespan."""

from __future__ import annotations

import asyncio
import logging

from app.bot.manager import bot_manager

logger = logging.getLogger(__name__)


async def run_bot() -> None:
    """Poll every configured Telegram bot until cancelled."""
    try:
        await bot_manager.start_all()
        await asyncio.Event().wait()
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("Telegram bot stopped unexpectedly")
    finally:
        shutdown = asyncio.create_task(bot_manager.shutdown_all())
        try:
            await asyncio.shield(shutdown)
        except asyncio.CancelledError:
            logger.info("Telegram bot shutdown interrupted by cancellation")
