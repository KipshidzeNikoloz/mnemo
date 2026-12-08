"""Telegram bot handler registration."""

from __future__ import annotations

from telegram.ext import Application, CommandHandler, MessageHandler, filters

from app.bot.commands import (
    cmd_link,
    cmd_space,
    cmd_spaces,
    cmd_start,
    cmd_status,
    cmd_unlink,
    handle_text,
)
from app.bot.media import (
    BotUpload,
    handle_document,
    handle_location,
    handle_photo,
    handle_voice,
)

__all__ = [
    "BotUpload",
    "cmd_link",
    "cmd_space",
    "cmd_spaces",
    "cmd_start",
    "cmd_status",
    "cmd_unlink",
    "handle_document",
    "handle_location",
    "handle_photo",
    "handle_text",
    "handle_voice",
    "register_handlers",
]


def register_handlers(application: Application) -> None:
    application.add_handler(CommandHandler("start", cmd_start))
    application.add_handler(CommandHandler("link", cmd_link))
    application.add_handler(CommandHandler("unlink", cmd_unlink))
    application.add_handler(CommandHandler("spaces", cmd_spaces))
    application.add_handler(CommandHandler("space", cmd_space))
    application.add_handler(CommandHandler("status", cmd_status))
    application.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text))
    application.add_handler(MessageHandler(filters.VOICE | filters.AUDIO, handle_voice))
    application.add_handler(MessageHandler(filters.PHOTO, handle_photo))
    application.add_handler(MessageHandler(filters.Document.ALL, handle_document))
    application.add_handler(MessageHandler(filters.LOCATION, handle_location))
