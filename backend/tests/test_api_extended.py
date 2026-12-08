import base64
import json
import uuid
from pathlib import Path

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import Attachment, ProcessingJob

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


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


async def test_search_pagination_and_map(make_client):
    client = await make_client()
    await register(client, "ext@example.com", "ext")

    bodies = ["alpha unique word", "beta other", "gamma third"]
    created = []
    for body in bodies:
        response = await create_note(client, {"body": body})
        assert response.status_code == 201, response.text
        created.append(response.json())

    search = (await client.get("/api/v1/notes", params={"q": "alpha"})).json()
    assert len(search["items"]) == 1
    assert search["items"][0]["body"] == "alpha unique word"

    page1 = (await client.get("/api/v1/notes", params={"limit": 2})).json()
    assert len(page1["items"]) == 2 and page1["next_cursor"]
    page2 = (
        await client.get("/api/v1/notes", params={"limit": 2, "cursor": page1["next_cursor"]})
    ).json()
    assert len(page2["items"]) == 1
    assert {item["id"] for item in page1["items"]} | {item["id"] for item in page2["items"]} == {
        note["id"] for note in created
    }

    located = await create_note(
        client,
        {
            "body": "Tbilisi trip #travel",
            "location_name": "Tbilisi",
            "latitude": 41.7151,
            "longitude": 44.8271,
        },
    )
    assert located.status_code == 201, located.text
    pins = (await client.get("/api/v1/map/notes")).json()["items"]
    pin = next(item for item in pins if item["id"] == located.json()["id"])
    assert pin["latitude"] == 41.7151
    assert pin["location_name"] == "Tbilisi"


async def test_note_patch_resyncs_date_refs(make_client):
    client = await make_client()
    await register(client, "patch@example.com", "patch")
    note = (await create_note(client, {"body": "/date tomorrow First"})).json()
    assert note["date_refs"][0]["label"] == "First"

    patched = await client.patch(
        f"/api/v1/notes/{note['id']}",
        json={"body": "/date 2026-12-25 Christmas", "entry_date": "2026-12-24"},
    )
    assert patched.status_code == 200, patched.text
    updated = patched.json()
    assert updated["entry_date"] == "2026-12-24"
    assert len(updated["date_refs"]) == 1
    assert updated["date_refs"][0]["target_date"] == "2026-12-25"
    assert updated["date_refs"][0]["label"] == "Christmas"


async def test_tag_crud_scoping(make_client):
    client = await make_client()
    await register(client, "tags@example.com", "tags")
    created = await client.post("/api/v1/tags", json={"name": "Travel", "color": "#0af"})
    assert created.status_code == 201, created.text
    tag = created.json()
    assert tag["slug"] == "travel"

    duplicate = await client.post("/api/v1/tags", json={"name": "travel"})
    assert duplicate.status_code == 409

    renamed = await client.patch(f"/api/v1/tags/{tag['id']}", json={"name": "Wander"})
    assert renamed.status_code == 200 and renamed.json()["name"] == "Wander"

    assert (await client.delete(f"/api/v1/tags/{tag['id']}")).status_code == 200
    assert (await client.get("/api/v1/tags")).json() == []


async def test_comment_edit_and_delete_permissions(make_client):
    owner = await make_client()
    editor = await make_client()
    viewer = await make_client()
    await register(owner, "commentowner@example.com", "comment_owner")
    await register(editor, "commenteditor@example.com", "comment_editor")
    await register(viewer, "commentviewer@example.com", "comment_viewer")

    space = (await owner.post("/api/v1/spaces", json={"name": "Comments"})).json()
    for client in (editor, viewer):
        assert (await client.post(f"/api/v1/spaces/join/{space['invite_code']}")).status_code == 200
    members = (await owner.get(f"/api/v1/spaces/{space['id']}/members")).json()
    viewer_id = next(m["user_id"] for m in members if m["username"] == "comment_viewer")
    await owner.patch(
        f"/api/v1/spaces/{space['id']}/members/{viewer_id}", json={"role": "viewer"}
    )

    note = (await create_note(owner, {"body": "Note", "space_id": space["id"]})).json()
    comment = (
        await viewer.post(f"/api/v1/notes/{note['id']}/comments", json={"body": "Viewer says"})
    ).json()
    assert (
        await viewer.patch(f"/api/v1/comments/{comment['id']}", json={"body": "edited"})
    ).status_code == 200
    assert (
        await editor.patch(f"/api/v1/comments/{comment['id']}", json={"body": "nope"})
    ).status_code == 403
    assert (await owner.delete(f"/api/v1/comments/{comment['id']}")).status_code == 200


async def test_attachment_and_note_delete_remove_files(make_client):
    client = await make_client()
    await register(client, "files@example.com", "files")
    note = (
        await create_note(
            client, {"body": "with file"}, files=[("files", ("x.png", PNG, "image/png"))]
        )
    ).json()
    attachment = note["attachments"][0]
    media_root = Path(get_settings().media_dir)
    async with SessionLocal() as session:
        row = await session.get(Attachment, uuid.UUID(attachment["id"]))
        original = media_root / row.storage_key
        thumb = media_root / (row.thumb_storage_key or "")
    assert original.is_file() and thumb.is_file()

    assert (await client.delete(f"/api/v1/attachments/{attachment['id']}")).status_code == 200
    assert not original.exists() and not thumb.exists()

    note2 = (
        await create_note(
            client, {"body": "delete note"}, files=[("files", ("y.png", PNG, "image/png"))]
        )
    ).json()
    attachment2 = note2["attachments"][0]
    async with SessionLocal() as session:
        row2 = await session.get(Attachment, uuid.UUID(attachment2["id"]))
        path2 = media_root / row2.storage_key
    assert (await client.delete(f"/api/v1/notes/{note2['id']}")).status_code == 200
    assert path2.exists()  # soft delete keeps media for Trash
    assert (await client.delete(f"/api/v1/notes/{note2['id']}/permanent")).status_code == 200
    assert not path2.exists()


async def test_job_retry_resets_failed_job(make_client, ai_server):
    client = await make_client()
    await register(client, "jobs@example.com", "jobs")
    await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": ai_server,
            "text_model": "mock-text",
            "audio_provider": "openai_compatible_audio",
            "audio_base_url": ai_server,
            "audio_model": "mock-whisper",
            "auto_transcribe": True,
            "auto_title": True,
        },
    )
    note = (
        await create_note(
            client,
            {"body": "voice"},
            files=[("files", ("v.wav", b"RIFF....WAVE", "audio/wav"))],
        )
    )
    assert note.status_code == 201, note.text
    note_id = note.json()["id"]
    jobs = (await client.get("/api/v1/jobs", params={"note_id": note_id})).json()
    job_items = jobs["items"] if isinstance(jobs, dict) else jobs
    job_id = job_items[0]["id"]

    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, uuid.UUID(job_id))
        row.status = "failed"
        row.attempts = 3
        row.error_message = "boom"
        await session.commit()

    retried = await client.post(f"/api/v1/jobs/{job_id}/retry")
    assert retried.status_code == 200, retried.text
    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, uuid.UUID(job_id))
        assert row.status == "queued"
        assert row.attempts == 0
        assert row.error_message is None


async def test_telegram_pairing_endpoints(make_client, monkeypatch):
    from sqlalchemy import select

    from app.config import get_settings
    from app.db.models import User
    from app.security.sessions import hash_session_token

    settings = get_settings()
    monkeypatch.setattr(settings, "telegram_bot_token", "123:test-token")

    async def fake_username(token: str | None = None) -> str:
        return "journal_test_bot"

    monkeypatch.setattr("app.api.v1.integrations.fetch_bot_username", fake_username)

    client = await make_client()
    await register(client, "telegram@example.com", "tester")

    status = (await client.get("/api/v1/integrations/telegram")).json()
    assert status["linked"] is False
    assert status["bot_source"] == "server"

    pair = await client.post("/api/v1/integrations/telegram/pair-code")
    assert pair.status_code == 200, pair.text
    code = pair.json()["code"]
    assert len(code) >= 20 and pair.json()["expires_at"]

    async with SessionLocal() as session:
        user = (await session.execute(select(User))).scalar_one()
        assert user.telegram_pair_token_hash == hash_session_token(code)
        assert user.telegram_pair_expires_at is not None

    assert (await client.delete("/api/v1/integrations/telegram")).status_code == 200
    async with SessionLocal() as session:
        user = (await session.execute(select(User))).scalar_one()
        assert user.telegram_pair_token_hash is None
        assert user.telegram_user_id is None
