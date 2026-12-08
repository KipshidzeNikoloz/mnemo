"""Deterministic worker failure/backoff, ffmpeg timeout, and admin surfaces."""
from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import (
    Attachment,
    JobStatus,
    Note,
    ProcessingJob,
    Space,
    SpaceMember,
    SpaceRole,
    User,
)
from app.security.crypto import encrypt_secret
from app.worker import handlers
from app.worker.handlers import process_job

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
UNREACHABLE_AI = "http://127.0.0.1:9/v1"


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


async def configure_unreachable_text(client) -> None:
    response = await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": UNREACHABLE_AI,
            "text_model": "mock-text",
            "auto_title": True,
            "auto_summary": False,
            "auto_tags": False,
            "review_mode": "auto_apply",
        },
    )
    assert response.status_code == 200, response.text


async def load_job(job_id: uuid.UUID) -> ProcessingJob:
    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, job_id)
        assert row is not None
        return row


async def test_worker_backoff_then_failure_and_retry(make_client):
    client = await make_client()
    await register(client, "worker-retry@example.com", "worker_retry")
    await configure_unreachable_text(client)
    note = (await create_note(client, {"body": "retry this enrichment"})).json()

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
    assert first_run_after > datetime.now(timezone.utc)
    assert 1.0 <= (first_run_after - datetime.now(timezone.utc)).total_seconds() <= 5.0

    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, job_id)
        row.run_after = datetime.now(timezone.utc) - timedelta(seconds=1)
        await session.commit()

    await process_job(job_id)
    second = await load_job(job_id)
    assert second.status == JobStatus.queued
    assert second.attempts == 2
    assert second.error_message
    assert second.run_after > first_run_after + timedelta(seconds=1)

    async with SessionLocal() as session:
        row = await session.get(ProcessingJob, job_id)
        row.run_after = datetime.now(timezone.utc) - timedelta(seconds=1)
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
    monkeypatch.setattr(
        handlers.asyncio, "create_subprocess_exec", fake_create_subprocess_exec
    )
    with pytest.raises(RuntimeError, match="timed out"):
        await handlers._convert_to_wav(
            Path(tmp_path) / "input.webm", str(Path(tmp_path) / "output.wav")
        )
    assert fake.killed is True


async def test_admin_stats_and_runtime_settings(make_client):
    admin = await make_client()
    member = await make_client()
    admin_user = await register(admin, "stats-admin@example.com", "stats_admin")
    member_user = await register(member, "stats-member@example.com", "stats_member")
    assert admin_user["is_admin"] is True
    assert member_user["is_admin"] is False

    space = (await admin.post("/api/v1/spaces", json={"name": "Stats"})).json()
    assert (
        await member.post(f"/api/v1/spaces/join/{space['invite_code']}")
    ).status_code == 200
    shared = await create_note(
        admin,
        {"body": "shared stats note", "space_id": space["id"]},
        files=[("files", ("stats.png", PNG, "image/png"))],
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
    job_note = (
        await create_note(admin, {"body": "queued enrichment"})
    ).json()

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

    for path in ("/api/v1/admin/stats", "/api/v1/admin/settings", "/api/v1/admin/users", "/api/v1/admin/invites"):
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
        await admin.patch(
            f"/api/v1/admin/users/{admin_user['id']}", json={"is_active": False}
        )
    ).status_code == 409
    assert (
        await admin.patch(
            f"/api/v1/admin/users/{admin_user['id']}", json={"is_admin": False}
        )
    ).status_code == 409
    assert (await admin.delete(f"/api/v1/admin/users/{admin_user['id']}")).status_code == 409

    invite = await admin.post(
        "/api/v1/admin/invites", json={"max_uses": 2, "expires_in_days": 3}
    )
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
    reset = await admin.post(
        f"/api/v1/admin/users/{alice_user['id']}/reset-password"
    )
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
    note = (
        await create_note(
            victim,
            {"body": "victim note"},
            files=[("files", ("victim.png", PNG, "image/png"))],
        )
    ).json()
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
        files=[("files", ("backup.png", PNG, "image/png"))],
    )
    assert dated.status_code == 201, dated.text
    dated_note = dated.json()

    await configure_unreachable_text(admin)
    job_note = (await create_note(admin, {"body": "job for backup"})).json()

    backup = await admin.get("/api/v1/admin/backup")
    assert backup.status_code == 200, backup.text
    assert backup.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(backup.content)) as archive:
        names = archive.namelist()
        assert "data.json" in names
        assert any(name.startswith("media/") for name in names)
        data = json.loads(archive.read("data.json"))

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
        job["note_id"] == job_note["id"]
        and job["stage"] == "enrich"
        and job["status"] == "queued"
        for job in data["processing_jobs"]
    )
    assert any(
        attachment["note_id"] == dated_note["id"] for attachment in data["attachments"]
    )


async def test_admin_delete_reassigns_sole_owner_spaces(make_client):
    admin = await make_client()
    victim = await make_client()
    admin_user = await register(
        admin, "owner-reassign-admin@example.com", "owner_reassign_admin"
    )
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

    regenerated = await admin.post(
        f"/api/v1/spaces/{space['id']}/invite-code/regenerate"
    )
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

    exported = next(
        user for user in data["users"] if user["id"] == admin_user["id"]
    )["ai_settings"]
    assert "text_custom_headers" not in exported
    assert "audio_custom_headers" not in exported
    assert exported["text_custom_headers_encrypted"] == {"X-Secret": text_ciphertext}
    assert exported["audio_custom_headers_encrypted"] == {
        "Audio-Secret": audio_ciphertext
    }


async def test_production_startup_warns_when_cookie_secure_disabled(
    monkeypatch, caplog
):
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
