"""Admin-owned AI providers, per-user preferences, SSRF guards and prompts."""

from __future__ import annotations

import json

import pytest
from sqlalchemy import select

from app.ai.base import BaseHTTPProvider, normalize_base_url
from app.ai.prompts import build_enrichment_prompt
from app.config import _DEFAULT_AI_ALLOWED_HOSTS, get_settings
from app.db.base import SessionLocal
from app.db.models import AppSetting, User
from app.security.crypto import decrypt_secret
from app.services.ai_settings_service import resolved_settings
from app.services.server_ai_settings import (
    SERVER_AI_SETTINGS_KEY,
    load_server_ai_settings,
)
from tests.helpers import create_note, register
from tests.mock_ai import state as mock_state


async def _server_ai_row() -> dict:
    async with SessionLocal() as session:
        value = await session.scalar(
            select(AppSetting.value).where(AppSetting.key == SERVER_AI_SETTINGS_KEY)
        )
    assert isinstance(value, dict)
    return value


def _authorization(entry: dict) -> str | None:
    for key, value in entry.get("headers", {}).items():
        if key.lower() == "authorization":
            return value
    return None


def _header_value(entry: dict, name: str) -> str | None:
    for key, value in entry.get("headers", {}).items():
        if key.lower() == name.lower():
            return value
    return None


async def _configure_server(client, ai_server: str, **overrides) -> dict:
    payload = {
        "text_provider": "openai_compatible",
        "text_base_url": ai_server,
        "text_api_key": "sk-server-secret-1234",
        "text_model": "mock-text",
        "text_json_mode": "auto",
        "audio_provider": "openai_compatible_audio",
        "audio_base_url": ai_server,
        "audio_api_key": "audio-server-secret-5678",
        "audio_model": "mock-whisper",
    }
    payload.update(overrides)
    response = await client.put("/api/v1/admin/ai", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


async def test_server_ai_is_admin_only_and_applies_to_every_user(make_client, ai_server):
    admin = await make_client()
    member = await make_client()
    await register(admin, "admin-ai@example.com", "admin_ai")
    await register(member, "member-ai@example.com", "member_ai")

    assert (await member.get("/api/v1/admin/ai")).status_code == 403
    assert (await member.put("/api/v1/admin/ai", json={"text_model": "x"})).status_code == 403

    configured = await _configure_server(admin, ai_server)
    assert configured["text_api_key"] != "sk-server-secret-1234"
    assert "••••" in configured["text_api_key"]
    assert "sk-server-secret-1234" not in json.dumps(configured)
    assert configured["text_configured"] is True
    assert configured["audio_configured"] is True

    # Provider fields are ignored on the per-user endpoint.
    prefs = await member.put(
        "/api/v1/settings/ai",
        json={
            "auto_title": False,
            "custom_prompt": "Use dry, factual summaries.",
            "text_base_url": "https://attacker.example/v1",
        },
    )
    assert prefs.status_code == 200, prefs.text
    user_view = (await member.get("/api/v1/settings/ai")).json()
    assert "text_base_url" not in user_view
    assert user_view["text_configured"] is True
    assert user_view["custom_prompt"] == "Use dry, factual summaries."

    async with SessionLocal() as session:
        row = await session.scalar(select(User).where(User.email == "member-ai@example.com"))
        assert row is not None
        member_resolved = resolved_settings(row)
        assert member_resolved["text_base_url"] == ai_server
        assert member_resolved["text_api_key"] == "sk-server-secret-1234"
        assert member_resolved["auto_title"] is False
        assert "text_base_url" not in row.ai_settings

    stored = await _server_ai_row()
    assert stored["text_api_key_encrypted"] != "sk-server-secret-1234"
    assert decrypt_secret(stored["text_api_key_encrypted"]) == "sk-server-secret-1234"


async def test_server_ai_connection_checks_and_model_discovery(make_client, ai_server):
    client = await make_client()
    await register(client, "server-ai@example.com", "server_ai")

    await _configure_server(client, ai_server)

    text_test = await client.post("/api/v1/admin/ai/test", json={"capability": "text"})
    assert text_test.status_code == 200, text_test.text
    assert text_test.json()["ok"] is True
    assert "mock-text" in text_test.json()["models"]

    audio_test = await client.post("/api/v1/admin/ai/test", json={"capability": "audio"})
    assert audio_test.status_code == 200, audio_test.text
    assert audio_test.json()["ok"] is True

    models = await client.post(
        "/api/v1/admin/ai/models", json={"kind": "text", "base_url": ai_server}
    )
    assert models.status_code == 200, models.text
    assert models.json()["models"] == ["mock-text", "mock-whisper"]

    invalid = await client.put(
        "/api/v1/admin/ai", json={"text_base_url": "ftp://invalid.example"}
    )
    assert invalid.status_code == 400


async def test_server_key_and_headers_do_not_follow_changed_base(make_client, ai_server):
    client = await make_client()
    await register(client, "key-scope@example.com", "key_scope")
    saved = await _configure_server(
        client,
        ai_server,
        text_custom_headers={"X-Gateway": "header-super-secret-1234"},
    )
    mask = saved["text_custom_headers"]["X-Gateway"]
    assert mask != "header-super-secret-1234"
    stored = await _server_ai_row()
    header_token = stored["text_custom_headers_encrypted"]["X-Gateway"]
    assert header_token != "header-super-secret-1234"
    assert decrypt_secret(header_token) == "header-super-secret-1234"

    same_base = await client.post(
        "/api/v1/admin/ai/models",
        json={
            "kind": "text",
            "provider": "openai_compatible",
            "base_url": ai_server,
            "api_key": saved["text_api_key"],
            "custom_headers": {"X-Gateway": mask},
        },
    )
    assert same_base.status_code == 200, same_base.text
    same_request = mock_state.requests[-1]
    assert _authorization(same_request) == "Bearer sk-server-secret-1234"
    assert _header_value(same_request, "X-Gateway") == "header-super-secret-1234"

    changed_base = ai_server.replace("/v1", "/v2")
    changed = await client.post(
        "/api/v1/admin/ai/models",
        json={
            "kind": "text",
            "provider": "openai_compatible",
            "base_url": changed_base,
            "api_key": saved["text_api_key"],
            "custom_headers": {"X-Gateway": mask},
        },
    )
    assert changed.status_code == 200, changed.text
    changed_request = mock_state.requests[-1]
    assert _authorization(changed_request) is None
    assert _header_value(changed_request, "X-Gateway") is None


async def test_user_preferences_prompt_and_legacy_provider_cleanup(make_client):
    client = await make_client()
    await register(client, "prefs@example.com", "prefs")

    initial = (await client.get("/api/v1/settings/ai")).json()
    assert initial["text_configured"] is False
    assert initial["audio_configured"] is False
    assert initial["custom_prompt"] == ""

    updated = await client.put(
        "/api/v1/settings/ai",
        json={
            "auto_transcribe": True,
            "auto_title": False,
            "auto_summary": False,
            "auto_tags": False,
            "review_mode": "auto_apply",
            "custom_prompt": "  Prefer concrete nouns.  ",
            "text_provider": "openai_compatible",
            "text_base_url": "https://ignored.example/v1",
        },
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["auto_transcribe"] is True
    assert body["auto_title"] is False
    assert body["review_mode"] == "auto_apply"
    assert body["custom_prompt"] == "Prefer concrete nouns."
    assert "text_provider" not in body

    too_long = await client.put("/api/v1/settings/ai", json={"custom_prompt": "x" * 4001})
    assert too_long.status_code == 400

    async with SessionLocal() as session:
        row = await session.scalar(select(User).where(User.email == "prefs@example.com"))
        assert row is not None
        assert row.ai_settings["custom_prompt"] == "Prefer concrete nouns."
        assert "text_base_url" not in row.ai_settings
        resolved = resolved_settings(row)
        assert resolved["review_mode"] == "auto_apply"
        assert resolved["custom_prompt"] == "Prefer concrete nouns."


def test_ssrf_allows_internal_by_default_but_blocks_metadata(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "ai_allowed_hosts", _DEFAULT_AI_ALLOWED_HOSTS)
    assert normalize_base_url("http://10.0.0.5:8080/v1") == "http://10.0.0.5:8080/v1"
    assert normalize_base_url("http://192.168.1.10/v1") == "http://192.168.1.10/v1"
    assert normalize_base_url("http://127.0.0.1:18080/v1") == "http://127.0.0.1:18080/v1"
    assert BaseHTTPProvider("http://192.168.1.10") is not None

    with pytest.raises(ValueError, match="disallowed internal"):
        normalize_base_url("http://169.254.169.254/latest/meta-data")
    with pytest.raises(ValueError, match="not allowed"):
        normalize_base_url("http://metadata.google.internal/latest/meta-data")


async def test_startup_loads_encrypted_provider_settings(db):
    from app.security.crypto import encrypt_secret
    from app.services.server_ai_settings import effective_server_ai_settings

    db.add(
        AppSetting(
            key=SERVER_AI_SETTINGS_KEY,
            value={
                "text_provider": "openai_compatible",
                "text_base_url": "http://192.168.1.50:8000/v1",
                "text_api_key_encrypted": encrypt_secret("startup-secret-1234"),
                "text_model": "local-model",
                "text_json_mode": "prompt_only",
                "text_custom_headers_encrypted": {
                    "X-Gateway": encrypt_secret("startup-header-1234")
                },
                "audio_provider": "openai_compatible_audio",
                "audio_base_url": "http://192.168.1.50:8001/v1",
                "audio_api_key_encrypted": None,
                "audio_model": "whisper-local",
                "audio_language": "en",
                "audio_custom_headers_encrypted": {},
            },
        )
    )
    await db.commit()
    await load_server_ai_settings(db)
    effective = effective_server_ai_settings()
    assert effective["text_base_url"] == "http://192.168.1.50:8000/v1"
    assert effective["text_api_key"] == "startup-secret-1234"
    assert effective["text_custom_headers"]["X-Gateway"] == "startup-header-1234"
    assert effective["text_json_mode"] == "prompt_only"
    assert effective["audio_language"] == "en"


async def test_reprocess_without_configured_provider_returns_400(make_client):
    client = await make_client()
    await register(client, "no-provider@example.com", "no_provider")
    response = await create_note(client, {"body": "Run AI with no provider"})
    assert response.status_code == 201, response.text
    note = response.json()

    reprocess = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["summary"]}
    )
    assert reprocess.status_code == 400
    assert (
        reprocess.json()["detail"]
        == "No AI provider is configured. Ask an administrator to configure AI in Administration."
    )

    no_tasks = await client.post(f"/api/v1/notes/{note['id']}/reprocess", json={})
    assert no_tasks.status_code == 400


def test_prompt_requires_english_and_novel_tags():
    messages = build_enrichment_prompt(
        "დღეს ვიყავი თბილისში",
        None,
        {"title": True, "summary": True, "tags": True},
        ["travel", "work"],
    )
    system = messages[0]["content"].lower()
    assert "english" in system
    assert "georgian" not in system
    assert "2 to 5" in system or "2–5" in system
    assert "whole existing-tag list" in system
    assert "new, specific tags" in system


def test_custom_prompt_is_appended_without_overriding_json_contract():
    messages = build_enrichment_prompt(
        "A short entry",
        None,
        {"title": True, "summary": True, "tags": True},
        custom_instructions="Use playful titles and one short sentence.",
    )
    system = messages[0]["content"]
    assert "Use playful titles and one short sentence." in system
    assert "never override" in system.lower()
    assert "strict JSON" in system


def test_linked_note_rendering_and_prompt_context():
    import uuid

    from app.common.note_links import extract_note_links, render_note_links

    linked_id = uuid.uuid4()
    body = f"See [[note:{linked_id}|Telegram Bot Note]] and the earlier note."
    assert extract_note_links(body) == [linked_id]

    rendered = render_note_links(body, {linked_id: {"title": "Telegram Bot Note"}})
    assert "[[note:" not in rendered
    assert "[linked note: Telegram Bot Note]" in rendered

    messages = build_enrichment_prompt(
        rendered,
        None,
        {"title": True, "summary": True, "tags": True},
        ["existing"],
        [
            {
                "title": "Telegram Bot Note",
                "summary": "The bot capture worked.",
                "snippet": "Testing the Telegram bot.",
            }
        ],
    )
    system = messages[0]["content"].lower()
    user = messages[1]["content"]
    assert "linked note context" in system
    assert "do not copy" in system
    assert "Linked note context" in user
    assert "The bot capture worked." in user
    assert "Testing the Telegram bot." in user
