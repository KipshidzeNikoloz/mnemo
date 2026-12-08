"""Per-stage processing: ffmpeg transcription and text enrichment."""
from __future__ import annotations

import asyncio
import logging
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import httpx
from sqlalchemy import and_, select

from app.ai.prompts import build_enrichment_prompt
from app.ai.providers import (
    audio_config_present,
    audio_provider_from_settings,
    text_config_present,
    text_provider_from_settings,
)
from app.common.documents import extract_document_text
from app.common.note_links import extract_note_links, render_note_links
from app.common.notes import sync_note_derived, upsert_ai_tags
from app.config import get_settings
from app.db.base import SessionLocal, request_wake_after_commit
from app.db.models import (
    Attachment,
    AttachmentKind,
    JobStage,
    JobStatus,
    Note,
    ProcessingJob,
    Tag,
    User,
)
from app.services.ai_settings_service import resolved_settings

logger = logging.getLogger(__name__)

PERMANENT_STATUS_CODES = {401, 403, 404}
TEXT_TASKS = ("title", "summary", "tags")
DOCUMENT_TEXT_LIMIT = 20_000
AUDIO_CONVERT_TIMEOUT = 300.0


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _pending_base(note: Note) -> dict:
    base = {
        "proposed_title": None,
        "proposed_summary": None,
        "proposed_tags": [],
        "proposed_transcript": None,
        "created_at": None,
    }
    if isinstance(note.pending_suggestion, dict):
        base.update(note.pending_suggestion)
    return base


def _error_text(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        response = exc.response
        body = ""
        if response is not None:
            try:
                body = response.text.strip()
            except Exception:  # pragma: no cover - defensive
                body = ""
        detail = f"HTTP {response.status_code}" if response is not None else "HTTP error"
        if body:
            detail = f"{detail}: {body[:500]}"
        return detail
    if isinstance(exc, httpx.TimeoutException):
        return f"Provider timed out: {exc}"[:2000]
    return (str(exc) or exc.__class__.__name__)[:2000]


def _is_transient(exc: Exception) -> bool:
    if isinstance(exc, httpx.HTTPStatusError):
        response = exc.response
        code = response.status_code if response is not None else 0
        return code in {408, 429} or 500 <= code < 600
    return isinstance(
        exc,
        (httpx.TransportError, httpx.TimeoutException, asyncio.TimeoutError, TimeoutError),
    )


def _is_permanent(exc: Exception) -> bool:
    if isinstance(exc, httpx.HTTPStatusError):
        response = exc.response
        code = response.status_code if response is not None else 0
        return code in PERMANENT_STATUS_CODES or (400 <= code < 500 and code not in {408, 429})
    return False


def _kill_process(process: asyncio.subprocess.Process) -> None:
    try:
        process.kill()
    except ProcessLookupError:
        pass


async def _convert_to_wav(source: Path, destination: str) -> None:
    try:
        process = await asyncio.create_subprocess_exec(
            "ffmpeg",
            "-y",
            "-i",
            str(source),
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            destination,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.PIPE,
        )
    except FileNotFoundError as exc:
        raise RuntimeError("ffmpeg is not available") from exc
    try:
        _, stderr = await asyncio.wait_for(
            process.communicate(), timeout=AUDIO_CONVERT_TIMEOUT
        )
    except asyncio.TimeoutError:
        _kill_process(process)
        await process.wait()
        raise RuntimeError("ffmpeg timed out converting audio") from None
    except asyncio.CancelledError:
        _kill_process(process)
        await process.wait()
        raise
    if process.returncode != 0:
        detail = (stderr or b"").decode("utf-8", "replace")[-500:]
        raise RuntimeError(f"ffmpeg failed to convert audio: {detail}")


async def _has_active_job(db, note_id, stage: JobStage) -> bool:
    result = await db.execute(
        select(ProcessingJob.id)
        .where(
            ProcessingJob.note_id == note_id,
            ProcessingJob.stage == stage,
            ProcessingJob.status.in_((JobStatus.queued, JobStatus.running)),
        )
        .limit(1)
    )
    return result.scalar_one_or_none() is not None


async def _handle_transcribe(db, job: ProcessingJob) -> None:
    note = await db.get(Note, job.note_id)
    attachment = await db.get(Attachment, job.attachment_id)
    user = await db.get(User, job.user_id)
    if note is None:
        raise RuntimeError("Note no longer exists")
    if attachment is None:
        raise RuntimeError("Audio attachment no longer exists")
    if user is None:
        raise RuntimeError("Note author no longer exists")

    resolved = resolved_settings(user)
    if not audio_config_present(resolved):
        raise RuntimeError("Audio transcription provider is not configured")

    source = Path(get_settings().media_dir) / attachment.storage_key
    if not source.is_file():
        raise RuntimeError("Audio file is missing from storage")

    provider = audio_provider_from_settings(resolved)
    job.provider_used = resolved.get("audio_provider")
    job.model_used = resolved.get("audio_model")

    handle, temp_path = tempfile.mkstemp(prefix="journal-audio-", suffix=".wav")
    os.close(handle)
    try:
        await _convert_to_wav(source, temp_path)
        transcript = await provider.transcribe(
            temp_path,
            filename=f"{Path(attachment.storage_key).stem}.wav",
            language=resolved.get("audio_language") or None,
        )
    finally:
        try:
            os.unlink(temp_path)
        except OSError:
            pass

    attachment.transcript = transcript
    # Serialize concurrent transcripts for the same note so the combination
    # always sees every committed attachment transcript.
    await db.execute(
        select(Note.id).where(Note.id == note.id).with_for_update()
    )
    audio_attachments = list(
        (
            await db.execute(
                select(Attachment)
                .where(
                    Attachment.note_id == note.id,
                    Attachment.kind == AttachmentKind.audio,
                )
                .order_by(Attachment.created_at)
            )
        ).scalars()
    )
    combined = "\n\n".join(
        text.strip()
        for text in (item.transcript for item in audio_attachments)
        if text and text.strip()
    )

    if resolved.get("review_mode") == "auto_apply":
        note.transcript_text = combined or None
        if not (note.body or "").strip() and combined:
            note.body = combined
        note.pending_suggestion = None
        await sync_note_derived(db, note, user.timezone)
    else:
        pending = _pending_base(note)
        pending["proposed_transcript"] = combined or transcript
        pending["created_at"] = _now().isoformat()
        note.pending_suggestion = pending

    job.status = JobStatus.completed
    job.error_message = None
    job.finished_at = _now()

    requested = job.requested_tasks
    if requested is not None:
        chain_tasks = [task for task in TEXT_TASKS if task in requested]
        chain = bool(chain_tasks)
    else:
        chain_tasks = None
        chain = bool(
            resolved.get("auto_title")
            or resolved.get("auto_summary")
            or resolved.get("auto_tags")
        )
    if chain and text_config_present(resolved):
        await db.flush()
        if await _has_active_job(db, note.id, JobStage.transcribe):
            return
        if not await _has_active_job(db, note.id, JobStage.enrich):
            db.add(
                ProcessingJob(
                    note_id=note.id,
                    attachment_id=None,
                    user_id=job.user_id,
                    stage=JobStage.enrich,
                    status=JobStatus.queued,
                    provider_used=resolved.get("text_provider"),
                    model_used=resolved.get("text_model"),
                    requested_tasks=chain_tasks,
                    run_after=_now(),
                )
            )
            request_wake_after_commit(db)


def _combine_transcript(note: Note, attachments: list[Attachment]) -> str:
    attachment_parts = [
        text.strip()
        for text in (
            item.transcript for item in attachments if item.kind == AttachmentKind.audio
        )
        if text and text.strip()
    ]
    parts: list[str] = []
    combined = (note.transcript_text or "").strip()
    joined = "\n\n".join(attachment_parts)
    if combined and combined != joined and combined not in attachment_parts:
        parts.append(combined)
    for part in attachment_parts:
        if part not in parts:
            parts.append(part)
    if isinstance(note.pending_suggestion, dict):
        proposed = note.pending_suggestion.get("proposed_transcript")
        if isinstance(proposed, str) and proposed.strip():
            proposed = proposed.strip()
            same_as_clips = " ".join(proposed.split()) == " ".join(joined.split())
            if proposed not in parts and not same_as_clips:
                parts.append(proposed)
    return "\n\n".join(parts)


async def _existing_tag_names(db, note: Note) -> list[str]:
    query = select(Tag.name)
    if note.space_id is not None:
        query = query.where(Tag.space_id == note.space_id)
    else:
        query = query.where(Tag.owner_user_id == note.author_id, Tag.space_id.is_(None))
    result = await db.execute(query.order_by(Tag.name).limit(30))
    return [name for name in result.scalars() if isinstance(name, str)]


async def _handle_enrich(db, job: ProcessingJob) -> None:
    note = await db.get(Note, job.note_id)
    user = await db.get(User, job.user_id)
    if note is None:
        raise RuntimeError("Note no longer exists")
    if user is None:
        raise RuntimeError("Note author no longer exists")

    resolved = resolved_settings(user)
    if not text_config_present(resolved):
        raise RuntimeError("Text enrichment provider is not configured")

    if job.requested_tasks is not None:
        enabled = {
            "title": "title" in job.requested_tasks,
            "summary": "summary" in job.requested_tasks,
            "tags": "tags" in job.requested_tasks,
        }
    else:
        enabled = {
            "title": bool(resolved.get("auto_title")),
            "summary": bool(resolved.get("auto_summary")),
            "tags": bool(resolved.get("auto_tags")),
        }
    job.provider_used = resolved.get("text_provider")
    job.model_used = resolved.get("text_model")
    if not any(enabled.values()):
        job.status = JobStatus.completed
        job.error_message = None
        job.finished_at = _now()
        return

    attachments = list(
        (
            await db.execute(select(Attachment).where(Attachment.note_id == note.id))
        ).scalars()
    )
    transcript = _combine_transcript(note, attachments)

    document_chunks: list[str] = []
    document_chars = 0
    for item in attachments:
        if item.kind != AttachmentKind.document:
            continue
        remaining = DOCUMENT_TEXT_LIMIT - document_chars
        if remaining <= 0:
            break
        text = await asyncio.to_thread(
            extract_document_text,
            Path(get_settings().media_dir) / item.storage_key,
            item.mime_type,
            item.original_filename,
        )
        if not text:
            continue
        chunk = f"{item.original_filename}:\n{text}"[:remaining]
        document_chunks.append(chunk)
        document_chars += len(chunk)
    document_text = "\n\n".join(document_chunks)

    if (
        not (note.body or "").strip()
        and not transcript.strip()
        and not document_text.strip()
    ):
        job.status = JobStatus.completed
        job.error_message = None
        job.finished_at = _now()
        return

    link_ids: list = []
    for found in (*extract_note_links(note.body), *extract_note_links(transcript)):
        if found != note.id and found not in link_ids:
            link_ids.append(found)
    link_ids = link_ids[:8]

    notes_by_id: dict = {}
    linked_notes: list[dict] = []
    if link_ids:
        scope = (
            Note.space_id == note.space_id
            if note.space_id is not None
            else and_(Note.author_id == note.author_id, Note.space_id.is_(None))
        )
        linked_rows = list(
            (
                await db.execute(
                    select(Note).where(Note.id.in_(link_ids), scope, Note.id != note.id)
                )
            ).scalars()
        )
        by_id = {item.id: item for item in linked_rows}
        for link_id in link_ids:
            linked = by_id.get(link_id)
            if linked is None:
                continue
            notes_by_id[link_id] = linked
            linked_notes.append(
                {
                    "title": linked.title,
                    "summary": linked.summary,
                    "snippet": " ".join((linked.body or "").split())[:400],
                }
            )

    rendered_body = render_note_links(note.body or "", notes_by_id)
    rendered_transcript = render_note_links(transcript, notes_by_id)
    existing_tags = await _existing_tag_names(db, note)
    messages = build_enrichment_prompt(
        rendered_body,
        rendered_transcript,
        enabled,
        existing_tags,
        linked_notes,
        document_text=document_text,
    )

    provider = text_provider_from_settings(resolved)
    result = await provider.enrich(messages)
    title = (
        result.get("title")
        if enabled["title"] and isinstance(result.get("title"), str)
        else None
    )
    summary = (
        result.get("summary")
        if enabled["summary"] and isinstance(result.get("summary"), str)
        else None
    )
    tags = (
        result.get("tags")
        if enabled["tags"] and isinstance(result.get("tags"), list)
        else []
    )

    if resolved.get("review_mode") == "auto_apply":
        explicit_title = (
            job.requested_tasks is not None and "title" in job.requested_tasks
        )
        if title and (explicit_title or not (note.title or "").strip()):
            note.title = title.strip()
        if summary:
            note.summary = summary.strip()
        if tags:
            await upsert_ai_tags(db, note, [str(tag) for tag in tags if str(tag).strip()])
        note.pending_suggestion = None
        await sync_note_derived(db, note, user.timezone)
    else:
        pending = _pending_base(note)
        if title:
            pending["proposed_title"] = title.strip()
        if summary:
            pending["proposed_summary"] = summary.strip()
        if tags:
            pending["proposed_tags"] = [str(tag).strip() for tag in tags if str(tag).strip()]
        pending["created_at"] = _now().isoformat()
        note.pending_suggestion = pending

    job.status = JobStatus.completed
    job.error_message = None
    job.finished_at = _now()


async def _schedule_failure(db, job_id, exc: Exception) -> None:
    await db.rollback()
    job = await db.get(ProcessingJob, job_id)
    if job is None:
        return
    job.error_message = _error_text(exc)
    if _is_transient(exc) and not _is_permanent(exc):
        attempts = int(job.attempts or 0)
        if attempts < int(job.max_attempts or 0):
            job.status = JobStatus.queued
            job.run_after = datetime.fromtimestamp(
                _now().timestamp() + 2**max(attempts, 1), tz=timezone.utc
            )
            job.finished_at = None
            await db.commit()
            return
    job.status = JobStatus.failed
    job.finished_at = _now()
    await db.commit()


async def process_job(job_id) -> None:
    """Process one claimed job in a fresh session; failures always persist."""
    async with SessionLocal() as db:
        job = await db.get(ProcessingJob, job_id)
        if job is None:
            return
        if job.status == JobStatus.queued:
            job.status = JobStatus.running
            job.attempts = (job.attempts or 0) + 1
            job.started_at = _now()
            await db.commit()
        elif job.status != JobStatus.running:
            return
        try:
            if job.stage == JobStage.transcribe:
                await _handle_transcribe(db, job)
            elif job.stage == JobStage.enrich:
                await _handle_enrich(db, job)
            else:
                raise RuntimeError(f"Unknown job stage: {job.stage}")
            await db.commit()
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - persisted to the job row
            logger.warning("Job %s failed: %s", job_id, _error_text(exc))
            await _schedule_failure(db, job_id, exc)
