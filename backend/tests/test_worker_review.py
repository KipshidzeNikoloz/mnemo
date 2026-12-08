"""AI job workers, review application and enrichment task scheduling."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.db.base import SessionLocal
from app.db.models import (
    Attachment,
    JobStage,
    JobStatus,
    Note,
    ProcessingJob,
)
from app.worker import handlers
from app.worker.handlers import process_job
from tests.helpers import (
    configure_ai_preferences,
    configure_server_ai,
    create_note,
    png_bytes,
    register,
    wav_bytes,
)
from tests.mock_ai import state as mock_state

UNREACHABLE_AI = "http://127.0.0.1:9/v1"


async def configure_text(client, ai_server: str, **overrides) -> None:
    provider = {
        "text_provider": "openai_compatible",
        "text_base_url": ai_server,
        "text_model": "mock-text",
    }
    prefs = {
        "auto_title": True,
        "auto_summary": True,
        "auto_tags": True,
        "review_mode": "review_required",
    }
    for key, value in overrides.items():
        if key.startswith("text_") or key.startswith("audio_"):
            provider[key] = value
        else:
            prefs[key] = value
    response = await configure_server_ai(client, **provider)
    assert response.status_code == 200, response.text
    response = await configure_ai_preferences(client, **prefs)
    assert response.status_code == 200, response.text


async def configure_unreachable_text(client) -> None:
    response = await configure_server_ai(
        client,
        text_provider="openai_compatible",
        text_base_url=UNREACHABLE_AI,
        text_model="mock-text",
    )
    assert response.status_code == 200, response.text
    response = await configure_ai_preferences(
        client,
        auto_title=True,
        auto_summary=False,
        auto_tags=False,
        review_mode="auto_apply",
    )
    assert response.status_code == 200, response.text


async def load_job(job_id: uuid.UUID) -> ProcessingJob:
    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, job_id)
        assert row is not None
        return row


async def test_review_apply_and_dismiss(make_client):
    client = await make_client()
    user = await register(client, "review@example.com", "review")
    response = await create_note(client, {"body": "Original", "title": "Manual"})
    assert response.status_code == 201, response.text
    note = response.json()

    async with SessionLocal() as session:
        row = await session.get(Note, uuid.UUID(note["id"]))
        row.pending_suggestion = {
            "proposed_title": "AI title",
            "proposed_summary": "AI summary",
            "proposed_tags": ["one", "two"],
            "proposed_transcript": None,
        }
        await session.commit()

    reviews = (await client.get("/api/v1/reviews")).json()["items"]
    assert [item["id"] for item in reviews] == [note["id"]]

    applied = await client.post(
        f"/api/v1/notes/{note['id']}/review/apply",
        json={
            "title": {"include": True, "value": "Approved title"},
            "summary": {"include": True, "value": "Approved summary"},
            "tags": {"include": True, "values": ["one"]},
        },
    )
    assert applied.status_code == 200, applied.text
    updated = applied.json()
    assert updated["title"] == "Approved title"
    assert updated["summary"] == "Approved summary"
    assert [tag["name"] for tag in updated["tags"]] == ["one"]
    assert updated["has_pending_review"] is False
    assert updated["id"] == note["id"]
    assert user["username"] == "review"

    async with SessionLocal() as session:
        row = await session.get(Note, uuid.UUID(note["id"]))
        row.pending_suggestion = {"proposed_title": "Another"}
        await session.commit()
    assert (await client.post(f"/api/v1/notes/{note['id']}/review/dismiss")).status_code == 200
    assert (await client.get("/api/v1/reviews")).json()["items"] == []


async def test_worker_chains_transcription_and_enrichment(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "voice@example.com", "voice")

    saved = await configure_server_ai(
        client,
        text_provider="openai_compatible",
        text_base_url=ai_server,
        text_model="mock-text",
        text_json_mode="auto",
        audio_provider="openai_compatible_audio",
        audio_base_url=ai_server,
        audio_model="mock-whisper",
    )
    assert saved.status_code == 200, saved.text
    saved = await configure_ai_preferences(
        client,
        auto_transcribe=True,
        auto_title=True,
        auto_summary=True,
        auto_tags=True,
        review_mode="review_required",
    )
    assert saved.status_code == 200, saved.text

    created = await create_note(
        client,
        {"body": ""},
        files=[("files", ("voice.wav", wav_bytes(), "audio/wav"))],
    )
    assert created.status_code == 201, created.text
    note_id = uuid.UUID(created.json()["id"])

    jobs = await client.get("/api/v1/jobs", params={"note_id": str(note_id)})
    assert jobs.status_code == 200
    payload = jobs.json()
    job_items = payload["items"] if isinstance(payload, dict) else payload
    assert any(job["stage"] == "transcribe" for job in job_items)

    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        pending = None
        for _ in range(100):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, note_id)
                suggestion = row.pending_suggestion if row is not None else None
                if (
                    suggestion
                    and suggestion.get("proposed_transcript")
                    and suggestion.get("proposed_title")
                ):
                    pending = suggestion
                    break
        assert pending is not None, "worker did not produce a pending suggestion"
        assert pending["proposed_transcript"] == "Mock voice transcript."
        assert pending["proposed_title"] == "Mock Title"
        assert pending["proposed_tags"] == ["mocktag", "second"]
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    reviews = (await client.get("/api/v1/reviews")).json()["items"]
    assert [item["id"] for item in reviews] == [str(note_id)]

    applied = await client.post(
        f"/api/v1/notes/{note_id}/review/apply",
        json={
            "transcript": {"include": True, "value": "Mock voice transcript."},
            "title": {"include": True},
            "summary": {"include": True},
            "tags": {"include": True, "values": ["mocktag", "second"]},
        },
    )
    assert applied.status_code == 200, applied.text
    note = applied.json()
    assert note["transcript_text"] == "Mock voice transcript."
    assert note["body"] == "Mock voice transcript."
    assert note["title"] == "Mock Title"
    assert {tag["name"] for tag in note["tags"]} == {"mocktag", "second"}

    assert any(entry["path"].endswith("/audio/transcriptions") for entry in mock_state.requests)
    assert any(entry["path"].endswith("/chat/completions") for entry in mock_state.requests)


async def test_worker_backoff_then_failure_and_retry(make_client):
    client = await make_client()
    await register(client, "worker-retry@example.com", "worker_retry")
    await configure_unreachable_text(client)
    note_response = await create_note(client, {"body": "retry this enrichment"})
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()

    jobs = (await client.get("/api/v1/jobs", params={"note_id": note["id"]})).json()
    items = jobs["items"] if isinstance(jobs, dict) else jobs
    job = next(item for item in items if item["stage"] == "enrich")
    assert job["status"] == "queued"
    job_id = uuid.UUID(job["id"])

    await process_job(job_id)
    first = await load_job(job_id)
    assert first.status == JobStatus.queued
    assert first.attempts == 1
    assert first.error_message
    first_run_after = first.run_after
    assert first_run_after > datetime.now(UTC)
    assert 1.0 <= (first_run_after - datetime.now(UTC)).total_seconds() <= 5.0

    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, job_id)
        row.run_after = datetime.now(UTC) - timedelta(seconds=1)
        await session.commit()

    await process_job(job_id)
    second = await load_job(job_id)
    assert second.status == JobStatus.queued
    assert second.attempts == 2
    assert second.error_message
    assert second.run_after > first_run_after + timedelta(seconds=1)

    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, job_id)
        row.run_after = datetime.now(UTC) - timedelta(seconds=1)
        await session.commit()

    await process_job(job_id)
    failed = await load_job(job_id)
    assert failed.status == JobStatus.failed
    assert failed.attempts == 3
    assert failed.error_message
    assert failed.finished_at is not None

    listed = await client.get("/api/v1/jobs", params={"status": "failed"})
    assert listed.status_code == 200
    listed_items = listed.json()
    listed_items = listed_items["items"] if isinstance(listed_items, dict) else listed_items
    assert [item["id"] for item in listed_items] == [str(job_id)]

    retried = await client.post(f"/api/v1/jobs/{job_id}/retry")
    assert retried.status_code == 200
    requeued = await load_job(job_id)
    assert requeued.status == JobStatus.queued
    assert requeued.attempts == 0
    assert requeued.error_message is None
    assert requeued.finished_at is None


async def test_ffmpeg_conversion_timeout_kills_the_process(monkeypatch, tmp_path):
    class FakeProcess:
        returncode = None

        def __init__(self) -> None:
            self.killed = False

        async def communicate(self):
            await asyncio.sleep(10)
            return b"", b""

        def kill(self) -> None:
            self.killed = True
            self.returncode = -9

        async def wait(self) -> int:
            return self.returncode

    fake = FakeProcess()

    async def fake_create_subprocess_exec(*args, **kwargs):
        return fake

    monkeypatch.setattr(handlers, "AUDIO_CONVERT_TIMEOUT", 0.02)
    monkeypatch.setattr(handlers.asyncio, "create_subprocess_exec", fake_create_subprocess_exec)
    with pytest.raises(RuntimeError, match="timed out"):
        await handlers._convert_to_wav(
            Path(tmp_path) / "input.webm", str(Path(tmp_path) / "output.wav")
        )
    assert fake.killed is True


async def test_granular_reprocess_jobs(make_client):
    client = await make_client()
    await register(client, "granular@example.com", "granular")
    await configure_text(
        client, UNREACHABLE_AI, auto_title=False, auto_summary=False, auto_tags=False
    )
    response = await create_note(client, {"body": "granular body"})
    assert response.status_code == 201, response.text
    note = response.json()

    reprocess = await client.post(f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["tags"]})
    assert reprocess.status_code == 200, reprocess.text

    async with SessionLocal() as session:
        job = (
            (
                await session.execute(
                    ProcessingJob.__table__.select()
                    .where(ProcessingJob.note_id == uuid.UUID(note["id"]))
                    .order_by(ProcessingJob.created_at.desc())
                )
            )
            .mappings()
            .first()
        )
        assert job is not None
        assert job["stage"] == "enrich"
        assert job["requested_tasks"] == ["tags"]

    invalid = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["nonsense"]}
    )
    assert invalid.status_code == 422


async def test_explicit_title_rerun_overwrites_existing_title(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "retitle@example.com", "retitler")
    await configure_text(
        client,
        ai_server,
        text_json_mode="auto",
        auto_title=True,
        auto_summary=False,
        auto_tags=False,
        review_mode="auto_apply",
    )
    response = await create_note(
        client, {"body": "a note that needs a better title", "title": "Manual title"}
    )
    assert response.status_code == 201, response.text
    note = response.json()

    reprocess = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["title"]}
    )
    assert reprocess.status_code == 200, reprocess.text

    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        title = None
        for _ in range(80):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, uuid.UUID(note["id"]))
                if row is not None and row.title == "Mock Title":
                    title = row.title
                    break
        assert title == "Mock Title"
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_multiple_audio_recordings_transcribe_all(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "multiaudio@example.com", "multiaudio")
    response = await configure_server_ai(
        client,
        audio_provider="openai_compatible_audio",
        audio_base_url=ai_server,
        audio_model="mock-whisper",
    )
    assert response.status_code == 200, response.text
    response = await configure_ai_preferences(
        client,
        auto_transcribe=True,
        auto_title=False,
        auto_summary=False,
        auto_tags=False,
        review_mode="auto_apply",
    )
    assert response.status_code == 200, response.text
    note_response = await create_note(
        client,
        {"body": "Two recordings"},
        files=[
            ("files", ("first.wav", wav_bytes(), "audio/wav")),
            ("files", ("second.wav", wav_bytes(), "audio/wav")),
        ],
    )
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()
    audio = [item for item in note["attachments"] if item["kind"] == "audio"]
    assert len(audio) == 2
    async with SessionLocal() as session:
        jobs = (
            (
                await session.execute(
                    select(ProcessingJob).where(
                        ProcessingJob.note_id == uuid.UUID(note["id"]),
                        ProcessingJob.stage == JobStage.transcribe,
                    )
                )
            )
            .scalars()
            .all()
        )
        assert len(jobs) == 2

    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        result = None
        for _ in range(120):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, uuid.UUID(note["id"]))
                attachments = (
                    (
                        await session.execute(
                            select(Attachment).where(
                                Attachment.note_id == uuid.UUID(note["id"]),
                                Attachment.kind == "audio",
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                if row and row.transcript_text and all(item.transcript for item in attachments):
                    result = (row, attachments)
                    break
        assert result is not None, "both recordings were not transcribed"
        row, attachments = result
        assert "Mock voice transcript." in row.transcript_text
        assert all(item.transcript == "Mock voice transcript." for item in attachments)
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_document_text_is_sent_to_enrichment(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "docai@example.com", "docai")
    await configure_text(
        client, ai_server, auto_tags=False, custom_prompt="Use concise, factual labels."
    )
    note_response = await create_note(
        client,
        {"body": ""},
        files=[
            (
                "files",
                ("context.txt", b"Project kickoff notes and decisions", "text/plain"),
            )
        ],
    )
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()
    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        pending = None
        for _ in range(100):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, uuid.UUID(note["id"]))
                if row and row.pending_suggestion:
                    pending = row.pending_suggestion
                    break
        assert pending is not None
        assert pending.get("proposed_summary") == "Mock summary"
        chat_requests = [
            item
            for item in mock_state.requests
            if str(item.get("path", "")).endswith("/chat/completions")
        ]
        assert chat_requests
        payload = chat_requests[-1]["json"]
        messages = json.dumps(payload.get("messages", []))
        assert "Project kickoff notes" in messages
        assert "Attached document text" in messages
        assert "Use concise, factual labels." in messages
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_empty_image_note_skips_llm(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "emptyai@example.com", "emptyai")
    await configure_text(client, ai_server)
    note_response = await create_note(
        client,
        {"body": ""},
        files=[("files", ("photo.png", png_bytes(), "image/png"))],
    )
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()
    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        completed = False
        for _ in range(100):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, uuid.UUID(note["id"]))
                jobs = (
                    (
                        await session.execute(
                            select(ProcessingJob).where(
                                ProcessingJob.note_id == uuid.UUID(note["id"])
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                if row and jobs and all(job.status.value == "completed" for job in jobs):
                    assert row.pending_suggestion is None
                    completed = True
                    break
        assert completed
        assert not [
            item
            for item in mock_state.requests
            if str(item.get("path", "")).endswith("/chat/completions")
        ]
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_auto_process_false_skips_jobs_and_reprocess_queues(make_client, ai_server):
    client = await make_client()
    await register(client, "optin@example.com", "optin")
    await configure_text(client, ai_server)
    response = await create_note(client, {"body": "Do not process yet", "auto_process": False})
    assert response.status_code == 201, response.text
    note = response.json()
    async with SessionLocal() as session:
        count = await session.scalar(
            select(func.count())
            .select_from(ProcessingJob)
            .where(ProcessingJob.note_id == uuid.UUID(note["id"]))
        )
        assert count == 0

    reprocess = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["summary"]}
    )
    assert reprocess.status_code == 200, reprocess.text
    async with SessionLocal() as session:
        job = (
            (
                await session.execute(
                    select(ProcessingJob).where(ProcessingJob.note_id == uuid.UUID(note["id"]))
                )
            )
            .scalars()
            .one()
        )
        assert job.stage == JobStage.enrich
        assert job.requested_tasks == ["summary"]


async def test_two_worker_loops_process_queue_without_stalling(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "concurrent@example.com", "concurrent")
    await configure_text(client, ai_server, auto_tags=False)
    notes = []
    for index in range(2):
        response = await create_note(
            client, {"body": f"Concurrent note {index}", "auto_process": False}
        )
        assert response.status_code == 201, response.text
        notes.append(response.json())
    for note in notes:
        response = await client.post(
            f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["summary"]}
        )
        assert response.status_code == 200, response.text

    tasks = [asyncio.create_task(worker_loop()) for _ in range(2)]
    wake_worker()
    try:
        completed = None
        for _ in range(120):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                rows = [await session.get(Note, uuid.UUID(note["id"])) for note in notes]
                if all(
                    row
                    and row.pending_suggestion
                    and row.pending_suggestion.get("proposed_summary") == "Mock summary"
                    for row in rows
                ):
                    completed = rows
                    break
        assert completed is not None
        async with SessionLocal() as session:
            jobs = (
                (
                    await session.execute(
                        select(ProcessingJob).where(
                            ProcessingJob.note_id.in_([uuid.UUID(n["id"]) for n in notes])
                        )
                    )
                )
                .scalars()
                .all()
            )
            assert len(jobs) == 2
            assert all(job.status.value == "completed" for job in jobs)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
