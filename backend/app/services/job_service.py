"""Queued processing-job creation for freshly written notes."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.providers import audio_config_present, text_config_present
from app.db.base import request_wake_after_commit
from app.db.models import Attachment, AttachmentKind, JobStage, JobStatus, ProcessingJob, User
from app.services.ai_settings_service import resolved_settings


TEXT_TASKS = ("title", "summary", "tags")


def _text_tasks(tasks: list[str]) -> list[str]:
    return [task for task in TEXT_TASKS if task in tasks]


def _any_auto(resolved: dict) -> bool:
    return bool(
        resolved.get("auto_title") or resolved.get("auto_summary") or resolved.get("auto_tags")
)


async def _existing_active_job(
    db: AsyncSession,
    note_id: uuid.UUID,
    stage: JobStage,
    attachment_id: uuid.UUID | None = None,
) -> bool:
    query = select(ProcessingJob.id).where(
        ProcessingJob.note_id == note_id,
        ProcessingJob.stage == stage,
        ProcessingJob.status.in_((JobStatus.queued, JobStatus.running)),
    )
    if attachment_id is not None:
        query = query.where(ProcessingJob.attachment_id == attachment_id)
    result = await db.execute(query.limit(1))
    return result.scalar_one_or_none() is not None


async def _has_active_transcribe(db: AsyncSession, note_id: uuid.UUID) -> bool:
    result = await db.execute(
        select(ProcessingJob.id)
        .where(
            ProcessingJob.note_id == note_id,
            ProcessingJob.stage == JobStage.transcribe,
            ProcessingJob.status.in_((JobStatus.queued, JobStatus.running)),
        )
        .limit(1)
    )
    return result.scalar_one_or_none() is not None


async def enqueue_jobs_for_note(
    db: AsyncSession,
    note,
    ai_settings: dict | None = None,
    audio_attachment_ids: list | None = None,
    tasks: list[str] | None = None,
) -> None:
    """Insert queued jobs per provider resolution rules; caller owns the commit.

    ``tasks`` selects explicit outputs (``transcribe``/``title``/``summary``/
    ``tags``); ``None`` keeps the legacy auto-flag behaviour.
    """
    resolved = ai_settings
    if resolved is None:
        author = await db.get(User, note.author_id)
        resolved = resolved_settings(author) if author is not None else {}

    attachments_query = select(Attachment).where(
        Attachment.note_id == note.id,
        Attachment.kind == AttachmentKind.audio,
    )
    if tasks is None:
        attachments_query = attachments_query.where(Attachment.transcript.is_(None))
    if audio_attachment_ids:
        ids: list[uuid.UUID] = []
        for item in audio_attachment_ids:
            if isinstance(item, uuid.UUID):
                ids.append(item)
            else:
                try:
                    ids.append(uuid.UUID(str(item)))
                except (ValueError, AttributeError, TypeError):
                    continue
        attachments_query = attachments_query.where(Attachment.id.in_(ids))
    attachments = list((await db.execute(attachments_query.order_by(Attachment.created_at))).scalars())

    text_ready = text_config_present(resolved)
    audio_ready = audio_config_present(resolved)

    if tasks is not None:
        requested = _text_tasks(tasks)
        if "transcribe" in tasks and audio_ready and attachments:
            queued = False
            for attachment in attachments:
                if await _existing_active_job(
                    db, note.id, JobStage.transcribe, attachment_id=attachment.id
                ):
                    continue
                db.add(
                    ProcessingJob(
                        note_id=note.id,
                        attachment_id=attachment.id,
                        user_id=note.author_id,
                        stage=JobStage.transcribe,
                        status=JobStatus.queued,
                        provider_used=resolved.get("audio_provider"),
                        model_used=resolved.get("audio_model"),
                        requested_tasks=requested,
                        run_after=datetime.now(timezone.utc),
                    )
                )
                queued = True
            if queued:
                await db.flush()
                request_wake_after_commit(db)

        if not requested or not text_ready:
            return
        if await _has_active_transcribe(db, note.id):
            return
        if await _existing_active_job(db, note.id, JobStage.enrich):
            return
        db.add(
            ProcessingJob(
                note_id=note.id,
                attachment_id=None,
                user_id=note.author_id,
                stage=JobStage.enrich,
                status=JobStatus.queued,
                provider_used=resolved.get("text_provider"),
                model_used=resolved.get("text_model"),
                requested_tasks=requested,
                run_after=datetime.now(timezone.utc),
            )
        )
        await db.flush()
        request_wake_after_commit(db)
        return

    if resolved.get("auto_transcribe") and audio_ready and attachments:
        queued = False
        for attachment in attachments:
            if await _existing_active_job(
                db, note.id, JobStage.transcribe, attachment_id=attachment.id
            ):
                continue
            db.add(
                ProcessingJob(
                    note_id=note.id,
                    attachment_id=attachment.id,
                    user_id=note.author_id,
                    stage=JobStage.transcribe,
                    status=JobStatus.queued,
                    provider_used=resolved.get("audio_provider"),
                    model_used=resolved.get("audio_model"),
                    run_after=datetime.now(timezone.utc),
                )
            )
            queued = True
        if queued:
            await db.flush()
            request_wake_after_commit(db)

    if not text_ready:
        return
    if not _any_auto(resolved):
        return
    if await _has_active_transcribe(db, note.id):
        return
    if await _existing_active_job(db, note.id, JobStage.enrich):
        return

    db.add(
        ProcessingJob(
            note_id=note.id,
            attachment_id=None,
            user_id=note.author_id,
            stage=JobStage.enrich,
            status=JobStatus.queued,
            provider_used=resolved.get("text_provider"),
            model_used=resolved.get("text_model"),
            run_after=datetime.now(timezone.utc),
        )
    )
    await db.flush()
    request_wake_after_commit(db)
