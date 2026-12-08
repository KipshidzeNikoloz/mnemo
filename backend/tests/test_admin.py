"""Administrative stats, settings, users, invites and backups."""

from __future__ import annotations

import io
import json
import logging
import uuid
import zipfile
from pathlib import Path

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import (
    Attachment,
    Note,
    Space,
    SpaceMember,
    SpaceRole,
    User,
)
from app.security.crypto import encrypt_secret
from tests.helpers import (
    configure_ai_preferences,
    configure_server_ai,
    create_note,
    png_bytes,
    register,
)


async def configure_unreachable_text(client) -> None:
    response = await configure_server_ai(
        client,
        text_provider="openai_compatible",
        text_base_url="http://127.0.0.1:9/v1",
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


async def test_admin_stats_and_runtime_settings(make_client):
    admin = await make_client()
    member = await make_client()
    admin_user = await register(admin, "stats-admin@example.com", "stats_admin")
    member_user = await register(member, "stats-member@example.com", "stats_member")
    assert admin_user["is_admin"] is True
    assert member_user["is_admin"] is False

    space = (await admin.post("/api/v1/spaces", json={"name": "Stats"})).json()
    assert (await member.post(f"/api/v1/spaces/join/{space['invite_code']}")).status_code == 200
    shared = await create_note(
        admin,
        {"body": "shared stats note", "space_id": space["id"]},
        files=[("files", ("stats.png", png_bytes(), "image/png"))],
    )
    assert shared.status_code == 201, shared.text
    shared_note = shared.json()
    assert (
        await member.post(
            f"/api/v1/notes/{shared_note['id']}/comments",
            json={"body": "a comment"},
        )
    ).status_code == 201
    async with SessionLocal() as session:
        note_row = await session.get(Note, uuid.UUID(shared_note["id"]))
        note_row.pending_suggestion = {"proposed_title": "Pending"}
        await session.commit()

    await configure_unreachable_text(admin)
    job_note_response = await create_note(admin, {"body": "queued enrichment"})
    assert job_note_response.status_code == 201, job_note_response.text
    job_note = job_note_response.json()

    stats = await admin.get("/api/v1/admin/stats")
    assert stats.status_code == 200, stats.text
    payload = stats.json()
    assert payload["users"] == 2
    assert payload["spaces"] == 1
    assert payload["notes"] == 2
    assert payload["attachments"] == 1
    assert payload["comments"] == 1
    assert payload["pending_reviews"] == 1
    assert payload["jobs_queued"] == 1
    assert payload["jobs_failed"] == 0
    assert payload["storage_bytes"] == shared_note["attachments"][0]["size_bytes"]
    assert payload["database_size_bytes"] is None or payload["database_size_bytes"] > 0

    for path in (
        "/api/v1/admin/stats",
        "/api/v1/admin/settings",
        "/api/v1/admin/users",
        "/api/v1/admin/invites",
    ):
        assert (await member.get(path)).status_code == 403

    settings = await admin.get("/api/v1/admin/settings")
    assert settings.status_code == 200
    body = settings.json()
    assert body["allow_registration"] is True
    assert body["send_images_to_llm"] is False
    assert isinstance(body["worker_concurrency"], int)
    assert body["default_text"]["provider"]

    updated = await admin.put(
        "/api/v1/admin/settings",
        json={"allow_registration": False, "send_images_to_llm": True},
    )
    assert updated.status_code == 200
    assert updated.json()["allow_registration"] is False
    assert updated.json()["send_images_to_llm"] is True
    fetched = (await admin.get("/api/v1/admin/settings")).json()
    assert fetched["allow_registration"] is False
    assert fetched["send_images_to_llm"] is True
    assert job_note["id"]


async def test_admin_users_invites_and_password_reset(make_client):
    admin = await make_client()
    alice = await make_client()
    admin_user = await register(admin, "manage-admin@example.com", "manage_admin")
    alice_user = await register(alice, "manage-alice@example.com", "manage_alice")

    users = await admin.get("/api/v1/admin/users")
    assert users.status_code == 200
    rows = {row["id"]: row for row in users.json()}
    assert rows[alice_user["id"]]["is_active"] is True
    assert rows[alice_user["id"]]["email"] == "manage-alice@example.com"
    assert (await alice.get("/api/v1/admin/users")).status_code == 403

    # The only active administrator cannot be disabled, demoted, or deleted.
    assert (
        await admin.patch(f"/api/v1/admin/users/{admin_user['id']}", json={"is_active": False})
    ).status_code == 409
    assert (
        await admin.patch(f"/api/v1/admin/users/{admin_user['id']}", json={"is_admin": False})
    ).status_code == 409
    assert (await admin.delete(f"/api/v1/admin/users/{admin_user['id']}")).status_code == 409

    invite = await admin.post("/api/v1/admin/invites", json={"max_uses": 2, "expires_in_days": 3})
    assert invite.status_code == 201, invite.text
    invite_body = invite.json()
    assert invite_body["max_uses"] == 2 and invite_body["uses_count"] == 0
    assert invite_body["token"] in invite_body["invite_url"]
    listed = await admin.get("/api/v1/admin/invites")
    assert [item["id"] for item in listed.json()] == [invite_body["id"]]
    assert (await alice.post("/api/v1/admin/invites")).status_code == 403
    revoked = await admin.delete(f"/api/v1/admin/invites/{invite_body['id']}")
    assert revoked.status_code == 200
    assert revoked.json()["revoked_at"] is not None

    assert (await alice.get("/api/v1/me")).status_code == 200
    reset = await admin.post(f"/api/v1/admin/users/{alice_user['id']}/reset-password")
    assert reset.status_code == 200, reset.text
    reset_body = reset.json()
    assert reset_body["token"] in reset_body["reset_url"]
    assert reset_body["expires_at"]

    consumed = await alice.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_body["token"], "new_password": "resetpassword123"},
    )
    assert consumed.status_code == 200
    assert (await alice.get("/api/v1/me")).status_code == 401
    old_login = await alice.post(
        "/api/v1/auth/login",
        json={"email_or_username": "manage_alice", "password": "password123"},
    )
    assert old_login.status_code == 401
    new_login = await alice.post(
        "/api/v1/auth/login",
        json={"email_or_username": "manage_alice", "password": "resetpassword123"},
    )
    assert new_login.status_code == 200
    reused = await alice.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_body["token"], "new_password": "anotherpass123"},
    )
    assert reused.status_code == 400
    assert (await alice.post("/api/v1/admin/invites")).status_code == 403


async def test_admin_delete_user_removes_content_and_media(make_client):
    admin = await make_client()
    victim = await make_client()
    await register(admin, "delete-admin@example.com", "delete_admin")
    victim_user = await register(victim, "delete-victim@example.com", "delete_victim")
    response = await create_note(
        victim,
        {"body": "victim note"},
        files=[("files", ("victim.png", png_bytes(), "image/png"))],
    )
    assert response.status_code == 201, response.text
    note = response.json()
    async with SessionLocal() as session:
        row = await session.get(Attachment, uuid.UUID(note["attachments"][0]["id"]))
        path = Path(get_settings().media_dir) / row.storage_key
    assert path.is_file()

    deleted = await admin.delete(f"/api/v1/admin/users/{victim_user['id']}")
    assert deleted.status_code == 200, deleted.text
    assert not path.exists()
    async with SessionLocal() as session:
        assert await session.get(User, uuid.UUID(victim_user["id"])) is None
        assert await session.get(Note, uuid.UUID(note["id"])) is None
    assert (await victim.get("/api/v1/me")).status_code == 401
    listed = (await admin.get("/api/v1/admin/users")).json()
    assert victim_user["id"] not in {item["id"] for item in listed}


async def test_admin_backup_includes_date_refs_jobs_and_media(make_client):
    admin = await make_client()
    await register(admin, "backup-admin@example.com", "backup_admin")

    dated = await create_note(
        admin,
        {"body": "/date 2026-12-25 Holiday", "title": "Dated"},
        files=[("files", ("backup.png", png_bytes(), "image/png"))],
    )
    assert dated.status_code == 201, dated.text
    dated_note = dated.json()

    await configure_unreachable_text(admin)
    job_note_response = await create_note(admin, {"body": "job for backup"})
    assert job_note_response.status_code == 201, job_note_response.text
    job_note = job_note_response.json()

    backup = await admin.get("/api/v1/admin/backup")
    assert backup.status_code == 200, backup.text
    assert backup.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(backup.content)) as archive:
        names = archive.namelist()
        assert "data.json" in names
        assert any(name.startswith("media/") for name in names)
        data = json.loads(archive.read("data.json"))
    assert data["users"]

    assert {
        "users",
        "spaces",
        "members",
        "notes",
        "note_date_refs",
        "tags",
        "note_tags",
        "comments",
        "attachments",
        "processing_jobs",
        "app_settings",
    } <= set(data)
    assert all("password_hash" not in user for user in data["users"])
    assert {note["id"] for note in data["notes"]} >= {
        dated_note["id"],
        job_note["id"],
    }
    assert any(
        ref["target_date"] == "2026-12-25" and ref["note_id"] == dated_note["id"]
        for ref in data["note_date_refs"]
    )
    assert any(
        job["note_id"] == job_note["id"] and job["stage"] == "enrich" and job["status"] == "queued"
        for job in data["processing_jobs"]
    )
    assert any(attachment["note_id"] == dated_note["id"] for attachment in data["attachments"])


async def test_admin_delete_reassigns_sole_owner_spaces(make_client):
    admin = await make_client()
    victim = await make_client()
    admin_user = await register(admin, "owner-reassign-admin@example.com", "owner_reassign_admin")
    victim_user = await register(
        victim, "owner-reassign-victim@example.com", "owner_reassign_victim"
    )
    assert admin_user["is_admin"] is True
    assert victim_user["is_admin"] is False

    space = (await victim.post("/api/v1/spaces", json={"name": "Sole owner"})).json()
    assert space["id"]

    deleted = await admin.delete(f"/api/v1/admin/users/{victim_user['id']}")
    assert deleted.status_code == 200, deleted.text

    async with SessionLocal() as session:
        membership = await session.get(
            SpaceMember,
            (uuid.UUID(space["id"]), uuid.UUID(admin_user["id"])),
        )
        assert membership is not None
        assert membership.role == SpaceRole.owner
        persisted = await session.get(Space, uuid.UUID(space["id"]))
        assert persisted is not None
        assert persisted.created_by == uuid.UUID(admin_user["id"])

    regenerated = await admin.post(f"/api/v1/spaces/{space['id']}/invite-code/regenerate")
    assert regenerated.status_code == 200, regenerated.text


async def test_admin_backup_omits_plaintext_custom_headers(make_client):
    admin = await make_client()
    admin_user = await register(admin, "backup-headers@example.com", "backup_headers")
    text_ciphertext = encrypt_secret("text-plain-secret")
    audio_ciphertext = encrypt_secret("audio-plain-secret")
    async with SessionLocal() as session:
        user = await session.get(User, uuid.UUID(admin_user["id"]))
        user.ai_settings = {
            "text_custom_headers": {"X-Legacy": "text-plain-secret"},
            "audio_custom_headers": {"X-Audio-Legacy": "audio-plain-secret"},
            "text_custom_headers_encrypted": {"X-Secret": text_ciphertext},
            "audio_custom_headers_encrypted": {"Audio-Secret": audio_ciphertext},
        }
        await session.commit()

    backup = await admin.get("/api/v1/admin/backup")
    assert backup.status_code == 200, backup.text
    with zipfile.ZipFile(io.BytesIO(backup.content)) as archive:
        raw = archive.read("data.json")
        data = json.loads(raw)
    assert b"text-plain-secret" not in raw
    assert b"audio-plain-secret" not in raw

    exported = next(user for user in data["users"] if user["id"] == admin_user["id"])["ai_settings"]
    assert "text_custom_headers" not in exported
    assert "audio_custom_headers" not in exported
    assert exported["text_custom_headers_encrypted"] == {"X-Secret": text_ciphertext}
    assert exported["audio_custom_headers_encrypted"] == {"Audio-Secret": audio_ciphertext}


async def test_production_startup_warns_when_cookie_secure_disabled(monkeypatch, caplog):
    import app.main as main_module

    monkeypatch.setattr(main_module.settings, "environment", "production")
    monkeypatch.setattr(main_module.settings, "cookie_secure", False)

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr(main_module, "reset_stuck_jobs", noop)
    monkeypatch.setattr(main_module, "worker_loop", noop)
    monkeypatch.setattr(main_module, "_acquire_telegram_lock", noop)

    with caplog.at_level(logging.WARNING, logger="app"):
        async with main_module.lifespan(main_module.app):
            pass

    assert any(
        record.levelno == logging.WARNING
        and "COOKIE_SECURE" in record.getMessage()
        and "HTTPS" in record.getMessage()
        for record in caplog.records
    )
