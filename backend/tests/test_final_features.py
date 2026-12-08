import asyncio
import io
import json
import uuid
import wave
import zipfile

from PIL import Image
from sqlalchemy import func, select

from app.common.documents import extract_document_text
from app.db.base import SessionLocal
from app.db.models import Attachment, Comment, JobStage, Note, ProcessingJob
from tests.mock_ai import state as mock_state


def wav_bytes(seconds: float = 0.2) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(16000)
        handle.writeframes(b"\x00\x00" * int(16000 * seconds))
    return buffer.getvalue()


def png_bytes() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (120, 90), (20, 120, 160)).save(buffer, format="PNG")
    return buffer.getvalue()


def docx_bytes(text: str) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            "word/document.xml",
            (
                '<w:document xmlns:w="http://schemas.openxmlformats.org/'
                'wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'
                f"{text}"
                "</w:t></w:r></w:p></w:body></w:document>"
            ),
        )
    return buffer.getvalue()


async def register(client, email: str, username: str) -> dict:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "password": "password123",
            "display_name": username.title(),
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def create_note(client, payload: dict, files: list | None = None):
    response = await client.post(
        "/api/v1/notes", data={"payload": json.dumps(payload)}, files=files or []
    )
    assert response.status_code == 201, response.text
    return response.json()


async def configure_text(client, ai_server: str, **overrides) -> None:
    payload = {
        "text_provider": "openai_compatible",
        "text_base_url": ai_server,
        "text_model": "mock-text",
        "auto_title": True,
        "auto_summary": True,
        "auto_tags": True,
        "review_mode": "review_required",
    }
    payload.update(overrides)
    response = await client.put("/api/v1/settings/ai", json=payload)
    assert response.status_code == 200, response.text


async def test_images_are_converted_to_webp(make_client):
    client = await make_client()
    await register(client, "webp@example.com", "webpuser")
    note = await create_note(
        client,
        {"body": "Image note"},
        files=[("files", ("photo.png", png_bytes(), "image/png"))],
    )
    attachment = note["attachments"][0]
    assert attachment["kind"] == "image"
    assert attachment["mime_type"] == "image/webp"
    response = await client.get(attachment["url"])
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("image/webp")
    assert response.content[:4] == b"RIFF"
    assert response.content[8:12] == b"WEBP"
    async with SessionLocal() as session:
        row = await session.get(Attachment, uuid.UUID(attachment["id"]))
        assert row is not None
        assert row.storage_key.endswith(".webp")
        assert row.size_bytes == len(response.content)
        assert row.thumb_storage_key


async def test_multiple_audio_recordings_transcribe_all(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "multiaudio@example.com", "multiaudio")
    response = await client.put(
        "/api/v1/settings/ai",
        json={
            "audio_provider": "openai_compatible_audio",
            "audio_base_url": ai_server,
            "audio_model": "mock-whisper",
            "auto_transcribe": True,
            "auto_title": False,
            "auto_summary": False,
            "auto_tags": False,
            "review_mode": "auto_apply",
        },
    )
    assert response.status_code == 200, response.text
    note = await create_note(
        client,
        {"body": "Two recordings"},
        files=[
            ("files", ("first.wav", wav_bytes(), "audio/wav")),
            ("files", ("second.wav", wav_bytes(), "audio/wav")),
        ],
    )
    audio = [item for item in note["attachments"] if item["kind"] == "audio"]
    assert len(audio) == 2
    async with SessionLocal() as session:
        jobs = (
            await session.execute(
                select(ProcessingJob).where(
                    ProcessingJob.note_id == uuid.UUID(note["id"]),
                    ProcessingJob.stage == JobStage.transcribe,
                )
            )
        ).scalars().all()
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
                    await session.execute(
                        select(Attachment).where(
                            Attachment.note_id == uuid.UUID(note["id"]),
                            Attachment.kind == "audio",
                        )
                    )
                ).scalars().all()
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


async def test_document_text_extraction():
    import tempfile
    from pathlib import Path

    with tempfile.TemporaryDirectory() as directory:
        text_path = Path(directory) / "note.md"
        text_path.write_text("# Heading\nBody text", encoding="utf-8")
        assert extract_document_text(text_path, "text/markdown", "note.md") == "# Heading\nBody text"
        docx_path = Path(directory) / "note.docx"
        docx_path.write_bytes(docx_bytes("Hello from docx"))
        assert extract_document_text(docx_path, None, "note.docx") == "Hello from docx"


async def test_document_text_is_sent_to_enrichment(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "docai@example.com", "docai")
    await configure_text(client, ai_server, auto_tags=False)
    note = await create_note(
        client,
        {"body": ""},
        files=[
            (
                "files",
                ("context.txt", b"Project kickoff notes and decisions", "text/plain"),
            )
        ],
    )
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
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_empty_image_note_skips_llm(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "emptyai@example.com", "emptyai")
    await configure_text(client, ai_server)
    note = await create_note(
        client,
        {"body": ""},
        files=[("files", ("photo.png", png_bytes(), "image/png"))],
    )
    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        completed = False
        for _ in range(100):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, uuid.UUID(note["id"]))
                jobs = (
                    await session.execute(
                        select(ProcessingJob).where(
                            ProcessingJob.note_id == uuid.UUID(note["id"])
                        )
                    )
                ).scalars().all()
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
    note = await create_note(
        client, {"body": "Do not process yet", "auto_process": False}
    )
    async with SessionLocal() as session:
        count = await session.scalar(
            select(func.count())
            .select_from(ProcessingJob)
            .where(ProcessingJob.note_id == uuid.UUID(note["id"]))
        )
        assert count == 0

    response = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["summary"]}
    )
    assert response.status_code == 200, response.text
    async with SessionLocal() as session:
        job = (
            await session.execute(
                select(ProcessingJob).where(
                    ProcessingJob.note_id == uuid.UUID(note["id"])
                )
            )
        ).scalars().one()
        assert job.stage == JobStage.enrich
        assert job.requested_tasks == ["summary"]


async def test_admin_stats_settings_and_backup(make_client):
    client = await make_client()
    admin = await register(client, "admin@example.com", "adminuser")
    assert admin["is_admin"] is True
    note = await create_note(
        client,
        {"body": "Backup me"},
        files=[("files", ("photo.png", png_bytes(), "image/png"))],
    )
    assert note["attachments"]

    stats = await client.get("/api/v1/admin/stats")
    assert stats.status_code == 200, stats.text
    assert stats.json()["users"] >= 1
    assert stats.json()["notes"] >= 1

    settings = await client.get("/api/v1/admin/settings")
    assert settings.status_code == 200
    assert settings.json()["send_images_to_llm"] is False
    updated = await client.put(
        "/api/v1/admin/settings", json={"send_images_to_llm": True}
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["send_images_to_llm"] is True
    assert (await client.get("/api/v1/admin/settings")).json()["send_images_to_llm"] is True

    other = await make_client()
    await register(other, "plain@example.com", "plainuser")
    assert (await other.get("/api/v1/admin/stats")).status_code == 403

    backup = await client.get("/api/v1/admin/backup")
    assert backup.status_code == 200, backup.text
    assert backup.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(backup.content)) as archive:
        names = archive.namelist()
        assert "data.json" in names
        assert any(name.startswith("media/") for name in names)
        data = json.loads(archive.read("data.json"))
        assert data["users"]
        assert all("password_hash" not in item for item in data["users"])


async def test_two_worker_loops_process_queue_without_stalling(make_client, ai_server):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "concurrent@example.com", "concurrent")
    await configure_text(client, ai_server, auto_tags=False)
    notes = [
        await create_note(client, {"body": f"Concurrent note {index}", "auto_process": False})
        for index in range(2)
    ]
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
                rows = [
                    await session.get(Note, uuid.UUID(note["id"])) for note in notes
                ]
                if all(
                    row and row.pending_suggestion
                    and row.pending_suggestion.get("proposed_summary") == "Mock summary"
                    for row in rows
                ):
                    completed = rows
                    break
        assert completed is not None
        async with SessionLocal() as session:
            jobs = (
                await session.execute(
                    select(ProcessingJob).where(
                        ProcessingJob.note_id.in_([uuid.UUID(n["id"]) for n in notes])
                    )
                )
            ).scalars().all()
            assert len(jobs) == 2
            assert all(job.status.value == "completed" for job in jobs)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def test_import_rejects_later_invalid_note_without_partial_rows(make_client):
    client = await make_client()
    await register(client, "atomic-import@example.com", "atomicimport")
    document = {
        "notes": [
            {
                "title": "Valid note",
                "body": "This note would be imported",
                "tags": ["kept"],
                "comments": ["A comment that must not survive"],
            },
            {
                "title": "Invalid note",
                "body": "Bad entry date",
                "entry_date": "not-a-date",
            },
        ]
    }
    response = await client.post(
        "/api/v1/export/import",
        files={
            "file": (
                "journal.json",
                json.dumps(document).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert response.status_code == 422, response.text
    async with SessionLocal() as session:
        for model in (Note, Comment, Attachment):
            assert (
                await session.scalar(select(func.count()).select_from(model)) == 0
            )
