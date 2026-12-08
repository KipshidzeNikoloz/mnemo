import asyncio
import base64
import io
import json
import uuid
import wave

from app.db.base import SessionLocal
from app.db.models import Note
from app.worker.runner import wake_worker, worker_loop
from tests.mock_ai import state as mock_state

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"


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
    return await client.post(
        "/api/v1/notes", data={"payload": json.dumps(payload)}, files=files or []
    )


async def test_personal_tenant_isolation(make_client):
    alice = await make_client()
    bob = await make_client()
    await register(alice, "alice@example.com", "alice")
    await register(bob, "bob@example.com", "bob")

    response = await create_note(
        alice, {"body": "Private thought /date 2026-12-25 Holiday #idea", "title": "Mine"}
    )
    assert response.status_code == 201, response.text
    note = response.json()
    assert [tag["name"] for tag in note["tags"]] == ["idea"]
    assert note["date_refs"][0]["target_date"] == "2026-12-25"

    assert (await bob.get(f"/api/v1/notes/{note['id']}")).status_code == 404
    assert (await bob.get("/api/v1/notes")).json()["items"] == []
    assert (await bob.get("/api/v1/tags")).json() == []
    assert (await bob.get("/api/v1/reviews")).json()["items"] == []


async def test_space_roles_and_viewer_commenting(make_client):
    owner = await make_client()
    editor = await make_client()
    viewer = await make_client()
    outsider = await make_client()
    await register(owner, "owner@example.com", "owner")
    await register(editor, "editor@example.com", "editor")
    await register(viewer, "viewer@example.com", "viewer")
    await register(outsider, "outsider@example.com", "outsider")

    space = (await owner.post("/api/v1/spaces", json={"name": "Family"})).json()
    joined = await editor.post(f"/api/v1/spaces/join/{space['invite_code']}")
    assert joined.status_code == 200 and joined.json()["role"] == "editor"
    joined_viewer = await viewer.post(f"/api/v1/spaces/join/{space['invite_code']}")
    assert joined_viewer.status_code == 200

    note_response = await create_note(
        editor, {"body": "Shared note /date tomorrow", "space_id": space["id"]}
    )
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()
    assert (await owner.get(f"/api/v1/notes/{note['id']}")).status_code == 200
    assert (await outsider.get(f"/api/v1/notes/{note['id']}")).status_code == 404

    members = (await owner.get(f"/api/v1/spaces/{space['id']}/members")).json()
    viewer_member = next(m for m in members if m["username"] == "viewer")
    demote = await owner.patch(
        f"/api/v1/spaces/{space['id']}/members/{viewer_member['user_id']}",
        json={"role": "viewer"},
    )
    assert demote.status_code == 200 and demote.json()["role"] == "viewer"

    blocked = await create_note(viewer, {"body": "nope", "space_id": space["id"]})
    assert blocked.status_code == 403
    comment = await viewer.post(f"/api/v1/notes/{note['id']}/comments", json={"body": "Nice"})
    assert comment.status_code == 201, comment.text
    assert (await viewer.patch(f"/api/v1/spaces/{space['id']}", json={"name": "x"})).status_code == 403
    assert (await outsider.get(f"/api/v1/spaces/{space['id']}")).status_code == 404


async def test_attachments_stream_range_and_reject_active_content(make_client):
    client = await make_client()
    await register(client, "media@example.com", "media")

    response = await create_note(
        client,
        {"body": "Media note"},
        files=[
            ("files", ("pixel.png", PNG, "image/png")),
            ("files", ("doc.pdf", PDF, "application/pdf")),
        ],
    )
    assert response.status_code == 201, response.text
    note = response.json()
    by_kind = {attachment["kind"]: attachment for attachment in note["attachments"]}
    assert set(by_kind) == {"image", "document"}

    audio_range = await client.get(
        f"/api/v1/attachments/{by_kind['image']['id']}", headers={"Range": "bytes=0-3"}
    )
    assert audio_range.status_code == 206
    assert audio_range.headers["content-range"].startswith("bytes 0-3/")
    assert audio_range.headers["x-content-type-options"] == "nosniff"

    thumb = await client.get(
        f"/api/v1/attachments/{by_kind['image']['id']}", params={"variant": "thumb"}
    )
    assert thumb.status_code == 200
    assert thumb.headers["content-type"] == "image/webp"

    svg = await create_note(
        client,
        {"body": "bad"},
        files=[("files", ("x.svg", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "image/svg+xml"))],
    )
    assert svg.status_code == 415


async def test_calendar_marks_entries_and_references(make_client):
    client = await make_client()
    await register(client, "cal@example.com", "cal")
    response = await create_note(
        client,
        {"body": "/date 2026-12-25 Holiday", "entry_date": "2026-12-01"},
    )
    assert response.status_code == 201, response.text

    month = (await client.get("/api/v1/calendar", params={"month": "2026-12"})).json()
    days = {day["date"]: day for day in month["days"]}
    assert days["2026-12-01"]["entry_count"] == 1
    assert days["2026-12-25"]["ref_count"] == 1

    day = (await client.get("/api/v1/calendar/day", params={"date": "2026-12-25"})).json()
    assert len(day["references"]) == 1
    assert day["references"][0]["body"] == "/date 2026-12-25 Holiday"


async def test_review_apply_and_dismiss(make_client):
    client = await make_client()
    user = await register(client, "review@example.com", "review")
    note = (await create_note(client, {"body": "Original", "title": "Manual"})).json()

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
    client = await make_client()
    await register(client, "voice@example.com", "voice")

    settings = {
        "text_provider": "openai_compatible",
        "text_base_url": ai_server,
        "text_model": "mock-text",
        "text_json_mode": "auto",
        "audio_provider": "openai_compatible_audio",
        "audio_base_url": ai_server,
        "audio_model": "mock-whisper",
        "auto_transcribe": True,
        "auto_title": True,
        "auto_summary": True,
        "auto_tags": True,
        "review_mode": "review_required",
    }
    saved = await client.put("/api/v1/settings/ai", json=settings)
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

    assert any(
        entry["path"].endswith("/audio/transcriptions") for entry in mock_state.requests
    )
    assert any(
        entry["path"].endswith("/chat/completions") for entry in mock_state.requests
    )


async def test_ai_settings_mask_and_connection_checks(make_client, ai_server):
    client = await make_client()
    await register(client, "settings@example.com", "settings")

    saved = await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": ai_server,
            "text_api_key": "sk-secret1234",
            "text_model": "mock-text",
            "text_json_mode": "auto",
            "audio_provider": "openai_compatible_audio",
            "audio_base_url": ai_server,
            "audio_model": "mock-whisper",
        },
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["text_api_key_encrypted"] == "sk-••••1234"
    assert "sk-secret1234" not in saved.text

    fetched = (await client.get("/api/v1/settings/ai")).json()
    assert fetched["text_base_url"] == ai_server
    assert fetched["audio_provider"] == "openai_compatible_audio"

    text_test = await client.post("/api/v1/settings/ai/test", json={"capability": "text"})
    assert text_test.status_code == 200, text_test.text
    assert text_test.json()["ok"] is True
    assert "mock-text" in text_test.json()["models"]

    audio_test = await client.post("/api/v1/settings/ai/test", json={"capability": "audio"})
    assert audio_test.status_code == 200
    assert audio_test.json()["ok"] is True

    models = await client.post("/api/v1/settings/ai/models", json={"base_url": ai_server})
    assert models.status_code == 200
    assert models.json()["models"] == ["mock-text", "mock-whisper"]

    invalid = await client.put(
        "/api/v1/settings/ai", json={"text_base_url": "ftp://invalid.example"}
    )
    assert invalid.status_code == 400
