import asyncio
import io
import json
import uuid
import wave

from app.db.base import SessionLocal
from app.db.models import Attachment, Note


def wav_bytes(seconds: float = 0.2) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(16000)
        handle.writeframes(b"\x00\x00" * int(16000 * seconds))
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


async def test_patch_transcript_and_sync_attachment(make_client):
    client = await make_client()
    await register(client, "transcript@example.com", "transcriber")

    note = await create_note(
        client,
        {"body": "Typed context", "title": "Voice plus text"},
        files=[("files", ("voice.wav", wav_bytes(), "audio/wav"))],
    )
    assert note["transcript_text"] is None

    patched = await client.patch(
        f"/api/v1/notes/{note['id']}",
        json={"transcript_text": "  Edited transcript  "},
    )
    assert patched.status_code == 200, patched.text
    body = patched.json()
    assert body["transcript_text"] == "Edited transcript"
    assert body["body"] == "Typed context"

    async with SessionLocal() as session:
        attachment = await session.get(Attachment, uuid.UUID(note["attachments"][0]["id"]))
        assert attachment is not None
        assert attachment.transcript == "Edited transcript"

    cleared = await client.patch(
        f"/api/v1/notes/{note['id']}", json={"transcript_text": ""}
    )
    assert cleared.status_code == 200
    assert cleared.json()["transcript_text"] is None


async def test_review_transcript_body_actions(make_client):
    client = await make_client()
    await register(client, "reviewtranscript@example.com", "reviewtranscript")

    existing = await create_note(client, {"body": "Existing body"})
    async with SessionLocal() as session:
        row = await session.get(Note, uuid.UUID(existing["id"]))
        row.pending_suggestion = {
            "proposed_transcript": "Spoken transcript",
            "proposed_tags": [],
        }
        await session.commit()

    applied = await client.post(
        f"/api/v1/notes/{existing['id']}/review/apply",
        json={
            "transcript": {"include": True},
            "transcript_body_action": "append",
        },
    )
    assert applied.status_code == 200, applied.text
    note = applied.json()
    assert note["transcript_text"] == "Spoken transcript"
    assert note["body"] == "Existing body\n\nSpoken transcript"

    empty = await create_note(client, {"body": "", "title": "Pending transcript"})
    async with SessionLocal() as session:
        row = await session.get(Note, uuid.UUID(empty["id"]))
        row.pending_suggestion = {"proposed_transcript": "Only speech"}
        await session.commit()

    applied = await client.post(
        f"/api/v1/notes/{empty['id']}/review/apply",
        json={"transcript": {"include": True}, "transcript_body_action": "auto"},
    )
    assert applied.status_code == 200
    assert applied.json()["body"] == "Only speech"
    assert applied.json()["transcript_text"] == "Only speech"

    invalid_note = await create_note(client, {"body": "Body"})
    async with SessionLocal() as session:
        row = await session.get(Note, uuid.UUID(invalid_note["id"]))
        row.pending_suggestion = {"proposed_transcript": "Speech"}
        await session.commit()
    invalid = await client.post(
        f"/api/v1/notes/{invalid_note['id']}/review/apply",
        json={"transcript": {"include": True}, "transcript_body_action": "bad"},
    )
    assert invalid.status_code == 422


async def test_auto_apply_keeps_transcript_separate_from_typed_body(
    make_client, ai_server
):
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "autotranscript@example.com", "autotranscript")
    await client.put(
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
    note = await create_note(
        client,
        {"body": "Typed context stays"},
        files=[("files", ("voice.wav", wav_bytes(), "audio/wav"))],
    )

    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        result = None
        for _ in range(100):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, uuid.UUID(note["id"]))
                if row is not None and row.transcript_text:
                    result = row
                    break
        assert result is not None, "worker did not store the transcript"
        assert result.transcript_text == "Mock voice transcript."
        assert result.body == "Typed context stays"
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
