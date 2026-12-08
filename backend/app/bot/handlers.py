"""Telegram bot handlers: capture text, media and locations into notes."""
from __future__ import annotations

import asyncio
import logging
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from telegram import Update
from telegram.ext import Application, CommandHandler, ContextTypes, MessageHandler, filters

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import (
    JobStatus,
    LocationSource,
    Note,
    NoteSource,
    ProcessingJob,
    Space,
    SpaceMember,
    SpaceRole,
    User,
)
from app.security.sessions import hash_session_token
from app.services import comments_service, notes_service

logger = logging.getLogger(__name__)

EDITOR_ROLES = (SpaceRole.owner, SpaceRole.editor)
NOT_LINKED_REPLY = "Not linked."

_DOCUMENT_MIME_ALLOWLIST = {
    "application/pdf",
    "application/json",
    "application/msword",
    "application/octet-stream",
    "application/rtf",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/csv",
    "text/markdown",
    "text/plain",
}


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


async def _reply(update: Update, text: str):
    message = update.effective_message
    if message is None:
        return None
    return await message.reply_text(text)


async def _fetch_telegram_file(update: Update, file_obj, kind: str):
    """Resolve a Telegram file, reporting API failures to the user."""
    try:
        return await file_obj.get_file()
    except Exception as exc:
        logger.warning(
            "Failed to fetch Telegram %s file (%s)", kind, type(exc).__name__
        )
        await _reply(update, "Could not download attachment.")
        return None


async def _user_by_telegram(db: AsyncSession, telegram_user_id: int | None) -> User | None:
    if telegram_user_id is None:
        return None
    return (
        await db.execute(select(User).where(User.telegram_user_id == telegram_user_id))
    ).scalar_one_or_none()


async def _linked_user(
    db: AsyncSession,
    update: Update,
    bot_owner_user_id: uuid.UUID | None = None,
) -> User | None:
    telegram_user = update.effective_user
    if telegram_user is None:
        return None
    user = await _user_by_telegram(db, telegram_user.id)
    if user is None:
        return None
    if bot_owner_user_id is not None and user.id != bot_owner_user_id:
        logger.warning(
            "Rejected Telegram user %s for bot owned by %s",
            telegram_user.id,
            bot_owner_user_id,
        )
        return None
    return user


async def _resolve_active_space(db: AsyncSession, user: User) -> uuid.UUID | None:
    if user.telegram_active_space_id is None:
        return None
    member = (
        await db.execute(
            select(SpaceMember).where(
                SpaceMember.space_id == user.telegram_active_space_id,
                SpaceMember.user_id == user.id,
            )
        )
    ).scalar_one_or_none()
    if member is not None and member.role in EDITOR_ROLES:
        return user.telegram_active_space_id
    user.telegram_active_space_id = None
    return None


async def _space_label(db: AsyncSession, space_id: uuid.UUID | None) -> str:
    if space_id is None:
        return "personal"
    space = await db.get(Space, space_id)
    if space is None:
        return "personal"
    return f"{space.slug} — {space.name}"


def _can_edit(user: User, note: Note, member_role: SpaceRole | None) -> bool:
    if note.space_id is None:
        return note.author_id == user.id
    return member_role in EDITOR_ROLES


async def _note_for_confirmation(
    db: AsyncSession, user: User, chat_id: int | None, msg_id: int | None
) -> Note | None:
    if chat_id is None or msg_id is None:
        return None
    note = (
        await db.execute(
            select(Note).where(
                Note.telegram_chat_id == chat_id, Note.telegram_msg_id == msg_id
            )
        )
    ).scalar_one_or_none()
    if note is None:
        return None
    member_role: SpaceRole | None = None
    if note.space_id is not None:
        member = (
            await db.execute(
                select(SpaceMember).where(
                    SpaceMember.space_id == note.space_id,
                    SpaceMember.user_id == user.id,
                )
            )
        ).scalar_one_or_none()
        member_role = member.role if member is not None else None
    if not _can_edit(user, note, member_role):
        return None
    return note


async def _queued_count(db: AsyncSession, note_id: uuid.UUID) -> int:
    result = await db.execute(
        select(func.count(ProcessingJob.id)).where(
            ProcessingJob.note_id == note_id,
            ProcessingJob.status == JobStatus.queued,
        )
    )
    return int(result.scalar_one())


async def _create_note_with_confirmation(
    db: AsyncSession,
    user: User,
    update: Update,
    space_id: uuid.UUID | None,
    body: str,
    label: str,
    uploads: list[BotUpload] | None = None,
) -> None:
    message = update.effective_message
    if message is None:
        return
    chat_id = message.chat_id
    note = await notes_service.create_note(
        db,
        user,
        {"body": body, "space_id": space_id},
        uploads=uploads or None,
        source=NoteSource.telegram,
        telegram_message=(chat_id, message.message_id),
    )
    queued = await _queued_count(db, note.id)
    sent = await message.reply_text(f"{label} • Queued: {queued}")
    note.telegram_chat_id = chat_id
    note.telegram_msg_id = sent.message_id
    await db.commit()


async def _download_upload(
    telegram_file, filename: str, content_type: str
) -> BotUpload:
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
    if mime_type.startswith("image/") or mime_type.startswith("audio/"):
        return True
    return mime_type in _DOCUMENT_MIME_ALLOWLIST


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
    async with SessionLocal() as db:
        user = await _linked_user(db, update, bot_owner_user_id)
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return
        space_id = await _resolve_active_space(db, user)
        try:
            upload = await _download_upload(telegram_file, filename, content_type)
        except Exception as exc:
            logger.warning(
                "Failed to download Telegram upload (%s)", type(exc).__name__
            )
            await message.reply_text("Could not download attachment.")
            return
        try:
            try:
                too_large = upload.path.stat().st_size > _max_upload_bytes()
            except OSError as exc:
                logger.warning(
                    "Failed to inspect Telegram upload (%s)", type(exc).__name__
                )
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


# --------------------------------------------------------------------------- commands


async def cmd_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    token = context.args[0].strip() if context.args else ""
    if token:
        await _link_account(update, token, context.bot_data.get("owner_user_id"))
        return
    await _reply(
        update,
        "Daily Journal bot.\n"
        "/link <token> — link your account\n"
        "Send text, voice, photos, files or a location to save.\n"
        "/spaces, /space <slug|personal>, /status, /unlink",
    )


async def cmd_link(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    token = context.args[0].strip() if context.args else ""
    if not token:
        await _reply(update, "Usage: /link <token>")
        return
    await _link_account(update, token, context.bot_data.get("owner_user_id"))


async def _link_account(
    update: Update, token: str, bot_owner_user_id: uuid.UUID | None = None
) -> None:
    message = update.effective_message
    telegram_user = update.effective_user
    if message is None or telegram_user is None:
        return

    async with SessionLocal() as db:
        owner = (
            await db.execute(
                select(User).where(User.telegram_user_id == telegram_user.id)
            )
        ).scalar_one_or_none()
        token_hash = hash_session_token(token)
        now = datetime.now(timezone.utc)
        candidate = (
            await db.execute(
                select(User).where(
                    User.telegram_pair_token_hash == token_hash,
                    User.telegram_pair_expires_at > now,
                )
            )
        ).scalar_one_or_none()
        if candidate is None:
            await message.reply_text("Invalid or expired token.")
            return
        if bot_owner_user_id is not None and candidate.id != bot_owner_user_id:
            await message.reply_text("This pairing code belongs to a different bot.")
            return
        if (
            candidate.telegram_bot_token_hash is not None
            and bot_owner_user_id != candidate.id
        ):
            await message.reply_text("This pairing code belongs to a different bot.")
            return
        if owner is not None and owner.id != candidate.id:
            await message.reply_text("This Telegram account is already linked to another user.")
            return

        candidate.telegram_user_id = telegram_user.id
        candidate.telegram_chat_id = message.chat_id
        candidate.telegram_username = telegram_user.username
        candidate.telegram_pair_token_hash = None
        candidate.telegram_pair_expires_at = None
        await db.commit()
        await message.reply_text(f"Linked to {candidate.display_name}.")


async def cmd_unlink(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None:
        return
    async with SessionLocal() as db:
        user = await _linked_user(db, update, context.bot_data.get("owner_user_id"))
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return
        user.telegram_user_id = None
        user.telegram_chat_id = None
        user.telegram_username = None
        user.telegram_active_space_id = None
        await db.commit()
        await message.reply_text("Unlinked.")


async def cmd_spaces(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None:
        return
    async with SessionLocal() as db:
        user = await _linked_user(db, update, context.bot_data.get("owner_user_id"))
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return
        active_id = await _resolve_active_space(db, user)
        spaces = (
            await db.execute(
                select(Space)
                .join(SpaceMember, SpaceMember.space_id == Space.id)
                .where(
                    SpaceMember.user_id == user.id,
                    SpaceMember.role.in_(EDITOR_ROLES),
                )
                .order_by(Space.name)
            )
        ).scalars().all()

        lines = [f"• personal — Personal{' (active)' if active_id is None else ''}"]
        for space in spaces:
            marker = " (active)" if active_id == space.id else ""
            lines.append(f"• {space.slug} — {space.name}{marker}")
        await message.reply_text("\n".join(lines))


async def cmd_space(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None:
        return
    target = context.args[0].strip().lower() if context.args else ""
    if not target:
        await message.reply_text("Usage: /space <slug|personal>")
        return

    async with SessionLocal() as db:
        user = await _linked_user(db, update, context.bot_data.get("owner_user_id"))
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return

        if target == "personal":
            user.telegram_active_space_id = None
            await db.commit()
            await message.reply_text("Active space: personal")
            return

        space = (
            await db.execute(
                select(Space)
                .join(SpaceMember, SpaceMember.space_id == Space.id)
                .where(
                    Space.slug == target,
                    SpaceMember.user_id == user.id,
                    SpaceMember.role.in_(EDITOR_ROLES),
                )
            )
        ).scalar_one_or_none()
        if space is None:
            await message.reply_text("Unknown space.")
            return
        user.telegram_active_space_id = space.id
        await db.commit()
        await message.reply_text(f"Active space: {space.slug} — {space.name}")


async def cmd_status(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None:
        return
    async with SessionLocal() as db:
        user = await _linked_user(db, update, context.bot_data.get("owner_user_id"))
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return
        active_id = await _resolve_active_space(db, user)
        label = await _space_label(db, active_id)

        job_count = (
            await db.execute(
                select(func.count(ProcessingJob.id)).where(
                    ProcessingJob.user_id == user.id,
                    ProcessingJob.status.in_((JobStatus.queued, JobStatus.running)),
                )
            )
        ).scalar_one()

        editable_space_ids = select(SpaceMember.space_id).where(
            SpaceMember.user_id == user.id,
            SpaceMember.role.in_(EDITOR_ROLES),
        )
        review_count = (
            await db.execute(
                select(func.count(Note.id)).where(
                    Note.pending_suggestion.is_not(None),
                    or_(Note.author_id == user.id, Note.space_id.in_(editable_space_ids)),
                )
            )
        ).scalar_one()

        await message.reply_text(
            f"Active space: {label}\n"
            f"Queued/running jobs: {int(job_count)}\n"
            f"Pending reviews: {int(review_count)}"
        )


# ------------------------------------------------------------------------ content


async def handle_text(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None or not (message.text or "").strip():
        return
    text = message.text or ""

    async with SessionLocal() as db:
        user = await _linked_user(db, update, context.bot_data.get("owner_user_id"))
        if user is None:
            await message.reply_text(NOT_LINKED_REPLY)
            return
        space_id = await _resolve_active_space(db, user)

        if message.reply_to_message is not None:
            note = await _note_for_confirmation(
                db,
                user,
                message.chat_id,
                message.reply_to_message.message_id,
            )
            if note is not None:
                try:
                    await comments_service.create_comment(db, user, note, text)
                    await db.commit()
                except Exception:
                    logger.exception("Failed to save Telegram comment")
                    await message.reply_text("Could not add comment.")
                    return
                await message.reply_text("Comment added.")
                return

        try:
            await _create_note_with_confirmation(
                db, user, update, space_id, text, "Saved note"
            )
        except Exception:
            logger.exception("Failed to save Telegram text note")
            await message.reply_text("Could not save note.")


async def handle_voice(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    if message is None:
        return
    voice = message.voice or message.audio
    if voice is None:
        return
    if voice.file_size is not None and voice.file_size > _max_upload_bytes():
        async with SessionLocal() as db:
            if (
                await _linked_user(
                    db, update, context.bot_data.get("owner_user_id")
                )
                is None
            ):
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
            if (
                await _linked_user(
                    db, update, context.bot_data.get("owner_user_id")
                )
                is None
            ):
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
        if (
            await _linked_user(db, update, context.bot_data.get("owner_user_id"))
            is None
        ):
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
                {"body": "", "space_id": space_id},
                source=NoteSource.telegram,
                telegram_message=(message.chat_id, message.message_id),
            )
            note.latitude = latitude
            note.longitude = longitude
            note.location_name = location_name
            note.location_source = LocationSource.bot
            await db.commit()
            queued = await _queued_count(db, note.id)
            sent = await message.reply_text(f"Saved location • Queued: {queued}")
            note.telegram_chat_id = message.chat_id
            note.telegram_msg_id = sent.message_id
            await db.commit()
        except Exception:
            logger.exception("Failed to save Telegram location note")
            await message.reply_text("Could not save location.")


def register_handlers(application: Application) -> None:
    application.add_handler(CommandHandler("start", cmd_start))
    application.add_handler(CommandHandler("link", cmd_link))
    application.add_handler(CommandHandler("unlink", cmd_unlink))
    application.add_handler(CommandHandler("spaces", cmd_spaces))
    application.add_handler(CommandHandler("space", cmd_space))
    application.add_handler(CommandHandler("status", cmd_status))
    application.add_handler(
        MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text)
    )
    application.add_handler(MessageHandler(filters.VOICE | filters.AUDIO, handle_voice))
    application.add_handler(MessageHandler(filters.PHOTO, handle_photo))
    application.add_handler(MessageHandler(filters.Document.ALL, handle_document))
    application.add_handler(MessageHandler(filters.LOCATION, handle_location))
