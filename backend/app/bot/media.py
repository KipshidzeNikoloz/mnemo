"""Telegram bot media and location handlers."""

from __future__ import annotations

import asyncio
import logging
import os
import tempfile
import uuid
from pathlib import Path

from telegram import Update
from telegram.ext import ContextTypes

from app.bot.commands import (
    NOT_LINKED_REPLY,
    _create_note_with_confirmation,
    _linked_user,
    _note_for_confirmation,
    _queued_count,
    _reply,
    _resolve_active_space,
)
from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import AttachmentKind, LocationSource, NoteSource
from app.services import notes_service
from app.services.storage_service import MIME_KIND

logger = logging.getLogger(__name__)

_DOCUMENT_MIME_ALLOWLIST = frozenset(
    mime for mime, kind in MIME_KIND.items() if kind == AttachmentKind.document
)


class BotUpload:
    """Starlette ``UploadFile``-like wrapper around a downloaded temp file."""

    def __init__(self, path: Path, filename: str, content_type: str) -> None:
        self.path = path
        self.filename = filename
        self.content_type = content_type
        self._offset = 0

    async def read(self, size: int = -1) -> bytes:
        def _read() -> bytes:
            with self.path.open("rb") as handle:
                handle.seek(self._offset)
                data = handle.read() if size is None or size < 0 else handle.read(size)
            self._offset += len(data)
            return data

        return await asyncio.to_thread(_read)

    def cleanup(self) -> None:
        try:
            self.path.unlink(missing_ok=True)
        except OSError:
            logger.warning("Could not remove Telegram temp file %s", self.path)


def _max_upload_bytes() -> int:
    return get_settings().max_upload_bytes


def _too_large_message() -> str:
    return f"File too large ({_max_upload_bytes() // (1024 * 1024)} MB max)."


async def _fetch_telegram_file(update: Update, file_obj, kind: str):
    """Resolve a Telegram file, reporting API failures to the user."""
    try:
        return await file_obj.get_file()
    except Exception as exc:
        logger.warning("Failed to fetch Telegram %s file (%s)", kind, type(exc).__name__)
        await _reply(update, "Could not download attachment.")
        return None


async def _download_upload(telegram_file, filename: str, content_type: str) -> BotUpload:
    suffix = Path(filename).suffix or ".bin"
    handle, raw_path = tempfile.mkstemp(prefix="journal-tg-", suffix=suffix)
    os.close(handle)
    path = Path(raw_path)
    try:
        await telegram_file.download_to_drive(custom_path=str(path))
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return BotUpload(path, filename, content_type)


def _safe_filename(name: str | None, fallback: str) -> str:
    candidate = Path(name or "").name.strip()
    return candidate or fallback


def _document_mime_allowed(mime_type: str) -> bool:
    mime = (mime_type or "").split(";", 1)[0].strip().lower()
    return mime in _DOCUMENT_MIME_ALLOWLIST


async def _save_upload(
    update: Update,
    telegram_file,
    filename: str,
    content_type: str,
    label: str,
    body: str = "",
    bot_owner_user_id: uuid.UUID | None = None,
) -> None:
    message = update.effective_message
    if message is None:
        return

    mime = (content_type or "").split(";", 1)[0].strip().lower()
    if mime not in MIME_KIND:
        await message.reply_text("Unsupported file type.")
        return

    async with SessionLocal() as db:
        user = await _linked_user(db, update, bot_owner_user_id)
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return
        space_id = await _resolve_active_space(db, user)
        try:
            upload = await _download_upload(telegram_file, filename, content_type)
        except Exception as exc:
            logger.warning("Failed to download Telegram upload (%s)", type(exc).__name__)
            await message.reply_text("Could not download attachment.")
            return
        try:
            try:
                too_large = upload.path.stat().st_size > _max_upload_bytes()
            except OSError as exc:
                logger.warning("Failed to inspect Telegram upload (%s)", type(exc).__name__)
                await message.reply_text("Could not download attachment.")
                return
            if too_large:
                await message.reply_text(_too_large_message())
                return
            try:
                await _create_note_with_confirmation(
                    db, user, update, space_id, body, label, uploads=[upload]
                )
            except Exception:
                logger.exception("Failed to save Telegram upload")
                await message.reply_text("Could not save attachment.")
        finally:
            upload.cleanup()


async def handle_voice(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None:
        return
    voice = message.voice or message.audio
    if voice is None:
        return
    if voice.file_size is not None and voice.file_size > _max_upload_bytes():
        async with SessionLocal() as db:
            if await _linked_user(db, update, context.bot_data.get("owner_user_id")) is None:
                await message.reply_text(NOT_LINKED_REPLY)
                return
        await message.reply_text(_too_large_message())
        return

    filename = _safe_filename(
        getattr(voice, "file_name", None),
        f"voice-{message.message_id}.ogg",
    )
    if "." not in filename:
        filename += ".ogg"
    content_type = getattr(voice, "mime_type", None) or "audio/ogg"
    telegram_file = await _fetch_telegram_file(update, voice, "voice")
    if telegram_file is None:
        return
    await _save_upload(
        update,
        telegram_file,
        filename,
        content_type,
        "Saved audio",
        bot_owner_user_id=context.bot_data.get("owner_user_id"),
    )


async def handle_photo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None or not message.photo:
        return
    photo = message.photo[-1]
    if photo.file_size is not None and photo.file_size > _max_upload_bytes():
        async with SessionLocal() as db:
            if await _linked_user(db, update, context.bot_data.get("owner_user_id")) is None:
                await message.reply_text(NOT_LINKED_REPLY)
                return
        await message.reply_text(_too_large_message())
        return

    telegram_file = await _fetch_telegram_file(update, photo, "photo")
    if telegram_file is None:
        return
    body = message.caption or ""
    await _save_upload(
        update,
        telegram_file,
        f"photo-{message.message_id}.jpg",
        "image/jpeg",
        "Saved photo",
        body,
        bot_owner_user_id=context.bot_data.get("owner_user_id"),
    )


async def handle_document(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None or message.document is None:
        return
    document = message.document
    mime_type = (document.mime_type or "application/octet-stream").lower()

    async with SessionLocal() as db:
        if await _linked_user(db, update, context.bot_data.get("owner_user_id")) is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return

    if document.file_size is not None and document.file_size > _max_upload_bytes():
        await message.reply_text(_too_large_message())
        return
    if not _document_mime_allowed(mime_type):
        await message.reply_text("Unsupported file type.")
        return

    filename = _safe_filename(document.file_name, f"document-{message.message_id}")
    telegram_file = await _fetch_telegram_file(update, document, "document")
    if telegram_file is None:
        return
    await _save_upload(
        update,
        telegram_file,
        filename,
        mime_type,
        "Saved file",
        message.caption or "",
        bot_owner_user_id=context.bot_data.get("owner_user_id"),
    )


async def handle_location(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None or message.location is None:
        return
    location = message.location
    latitude = location.latitude
    longitude = location.longitude
    if message.venue is not None and message.venue.title:
        location_name = message.venue.title
    else:
        location_name = f"{latitude:.5f}, {longitude:.5f}"

    async with SessionLocal() as db:
        user = await _linked_user(db, update, context.bot_data.get("owner_user_id"))
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return

        if message.reply_to_message is not None:
            note = await _note_for_confirmation(
                db,
                user,
                message.chat_id,
                message.reply_to_message.message_id,
            )
            if note is not None:
                note.latitude = latitude
                note.longitude = longitude
                note.location_name = location_name
                note.location_source = LocationSource.bot
                await db.commit()
                await message.reply_text("Location updated.")
                return

        space_id = await _resolve_active_space(db, user)
        try:
            note = await notes_service.create_note(
                db,
                user,
                {
                    "body": "",
                    "space_id": space_id,
                    "location_name": location_name,
                    "latitude": latitude,
                    "longitude": longitude,
                    "location_source": LocationSource.bot,
                },
                source=NoteSource.telegram,
                telegram_message=(message.chat_id, message.message_id),
            )
            await db.commit()
            queued = await _queued_count(db, note.id)
            sent = await message.reply_text(f"Saved location • Queued: {queued}")
            note.telegram_chat_id = message.chat_id
            note.telegram_msg_id = sent.message_id
            await db.commit()
        except Exception:
            logger.exception("Failed to save Telegram location note")
            await message.reply_text("Could not save location.")
