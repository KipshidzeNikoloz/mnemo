"""AI key scoping, SSRF guards, model discovery and geocode failure mapping."""
from __future__ import annotations

import json

import pytest
from sqlalchemy import select

from app.ai.base import BaseHTTPProvider, normalize_base_url
from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import User
from app.security.crypto import decrypt_secret, encrypt_secret
from app.services.ai_settings_service import (
    api_key_for_base,
    draft_settings,
    public_settings,
    resolved_settings,
    update_settings,
)
from app.services import geocode_service
from app.services.geocode_service import GeocodingUnavailableError
from tests.mock_ai import state as mock_state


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


async def _stored_ai_settings(email: str) -> dict:
    async with SessionLocal() as session:
        saved = await session.scalar(select(User).where(User.email == email))
        assert saved is not None
        return dict(saved.ai_settings or {})


async def _create_note(client, body: str) -> dict:
    response = await client.post(
        "/api/v1/notes", data={"payload": json.dumps({"body": body})}, files=[]
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_global_text_key_only_follows_its_configured_base_url(db, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(
        settings, "default_text_base_url", "https://global-ai.example/v1"
    )
    monkeypatch.setattr(settings, "default_text_api_key", "sk-global-secret")

    custom_base = "https://custom-ai.example/v1"
    custom_user = User(
        email="custom-ai@example.com",
        username="custom_ai",
        display_name="Custom AI",
        password_hash="unused",
        ai_settings={"text_base_url": custom_base},
    )
    global_user = User(
        email="global-ai@example.com",
        username="global_ai",
        display_name="Global AI",
        password_hash="unused",
        ai_settings={},
    )
    user_key_user = User(
        email="user-key-ai@example.com",
        username="user_key_ai",
        display_name="User Key AI",
        password_hash="unused",
        ai_settings={
            "text_base_url": custom_base,
            "text_api_key_encrypted": encrypt_secret("sk-user-owned"),
        },
    )
    db.add_all([custom_user, global_user, user_key_user])
    await db.flush()

    custom = resolved_settings(custom_user)
    assert custom["text_base_url"] == custom_base
    assert custom["text_api_key"] is None
    assert api_key_for_base(custom_user, "text", custom_base) is None

    # A masked UI placeholder must never become an outbound credential.
    draft = draft_settings(
        custom_user,
        {"text_base_url": custom_base, "text_api_key": "sk-••••1234"},
    )
    assert draft["text_api_key"] is None
    assert "••••" not in json.dumps(draft)

    standard = resolved_settings(global_user)
    assert standard["text_base_url"] == "https://global-ai.example/v1"
    assert standard["text_api_key"] == "sk-global-secret"
    assert (
        api_key_for_base(global_user, "text", "https://global-ai.example/v1/")
        == "sk-global-secret"
    )

    # Public settings only expose a mask, never the server-wide plaintext key.
    public = public_settings(global_user)
    assert public["text_api_key"] != "sk-global-secret"
    assert "••••" in public["text_api_key"]
    assert "sk-global-secret" not in json.dumps(public)

    # A user-supplied key remains valid for that user's custom endpoint.
    assert api_key_for_base(user_key_user, "text", custom_base) == "sk-user-owned"


def test_ssrf_rejects_metadata_and_private_hosts(monkeypatch):
    monkeypatch.setenv("AI_ALLOWED_HOSTS", "127.0.0.1,localhost")
    with pytest.raises(ValueError, match="disallowed internal"):
        normalize_base_url("http://169.254.169.254/latest/meta-data")
    with pytest.raises(ValueError, match="disallowed internal"):
        normalize_base_url("http://10.0.0.5:8080/v1")
    with pytest.raises(ValueError, match="disallowed internal"):
        BaseHTTPProvider("http://192.168.1.10")

    # Loopback is allowed only through the explicit environment allowlist.
    assert (
        normalize_base_url("http://127.0.0.1:18080/v1")
        == "http://127.0.0.1:18080/v1"
    )
    monkeypatch.setenv("AI_ALLOWED_HOSTS", "localhost")
    with pytest.raises(ValueError, match="disallowed internal"):
        normalize_base_url("http://127.0.0.1:18080/v1")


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


async def test_models_endpoint_scopes_global_key_and_ignores_masked_placeholder(
    make_client, ai_server, monkeypatch
):
    settings = get_settings()
    monkeypatch.setattr(settings, "default_text_api_key", "sk-global-secret")
    monkeypatch.setattr(
        settings, "default_text_base_url", "https://global-ai.example/v1"
    )
    client = await make_client()
    await register(client, "key-scope@example.com", "key_scope")

    custom = await client.post(
        "/api/v1/settings/ai/models",
        json={
            "kind": "text",
            "provider": "openai_compatible",
            "base_url": ai_server,
            "api_key": "sk-••••1234",
        },
    )
    assert custom.status_code == 200, custom.text
    custom_request = mock_state.requests[-1]
    assert custom_request["path"].rstrip("/").endswith("/models")
    assert _authorization(custom_request) is None

    # The global key is only attached when the base matches the configured default.
    monkeypatch.setattr(settings, "default_text_base_url", ai_server)
    matching = await client.post(
        "/api/v1/settings/ai/models",
        json={
            "kind": "text",
            "provider": "openai_compatible",
            "base_url": ai_server,
            "api_key": "sk-••••1234",
        },
    )
    assert matching.status_code == 200, matching.text
    matching_request = mock_state.requests[-1]
    assert _authorization(matching_request) == "Bearer sk-global-secret"


async def test_model_discovery_works_for_audio_and_text(make_client, ai_server):
    client = await make_client()
    await register(client, "models@example.com", "models")

    for kind, provider in (
        ("audio", "openai_compatible_audio"),
        ("text", "openai_compatible"),
    ):
        response = await client.post(
            "/api/v1/settings/ai/models",
            json={"kind": kind, "provider": provider, "base_url": ai_server},
        )
        assert response.status_code == 200, response.text
        assert response.json()["models"] == ["mock-text", "mock-whisper"]

    model_requests = [
        entry
        for entry in mock_state.requests
        if entry["method"] == "GET" and entry["path"].rstrip("/").endswith("/models")
    ]
    assert len(model_requests) == 2


async def test_geocode_service_wraps_non_http_failures(monkeypatch):
    class FakeClient:
        def __init__(self, *args, **kwargs) -> None:
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc) -> bool:
            return False

        async def get(self, *args, **kwargs):
            raise ValueError("upstream returned invalid JSON")

    monkeypatch.setattr(geocode_service, "_cache", {})
    monkeypatch.setattr(geocode_service, "_last_call", 0.0)
    monkeypatch.setattr(geocode_service.httpx, "AsyncClient", FakeClient)
    with pytest.raises(GeocodingUnavailableError):
        await geocode_service.search_places("Unique service failure query")


async def test_geocode_failure_is_friendly_and_empty_results_pass_through(
    make_client, monkeypatch
):
    client = await make_client()
    await register(client, "geocode@example.com", "geocode")

    async def unavailable(_: str) -> list[dict]:
        raise GeocodingUnavailableError("upstream decoding failed")

    monkeypatch.setattr("app.api.v1.geocode.search_places", unavailable)
    failed = await client.get("/api/v1/geocode", params={"q": "Tbilisi"})
    assert failed.status_code == 502
    assert failed.json()["detail"] == "Geocoding service unavailable"

    async def empty(_: str) -> list[dict]:
        return []

    monkeypatch.setattr("app.api.v1.geocode.search_places", empty)
    ok = await client.get("/api/v1/geocode", params={"q": "Tbilisi"})
    assert ok.status_code == 200
    assert ok.json() == {"results": []}


async def test_custom_headers_are_encrypted_masked_and_preserved(make_client, ai_server):
    client = await make_client()
    await register(client, "headers@example.com", "headers")
    secret = "header-super-secret-1234"
    changed_base = ai_server.replace("/v1", "/v2")
    saved = await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": ai_server,
            "text_model": "gpt-test",
            "text_custom_headers": {"X-Gateway": secret},
        },
    )
    assert saved.status_code == 200, saved.text
    mask = saved.json()["text_custom_headers"]["X-Gateway"]
    assert mask != secret
    assert secret not in json.dumps(saved.json())

    stored = await _stored_ai_settings("headers@example.com")
    assert "text_custom_headers" not in stored
    token = stored["text_custom_headers_encrypted"]["X-Gateway"]
    assert token != secret
    assert decrypt_secret(token) == secret

    user = User(ai_settings=stored)
    assert resolved_settings(user)["text_custom_headers"]["X-Gateway"] == secret

    # A masked resubmit keeps the saved secret when the endpoint is unchanged.
    same_url = await client.put(
        "/api/v1/settings/ai",
        json={
            "text_base_url": ai_server + "/",
            "text_custom_headers": {"X-Gateway": mask},
        },
    )
    assert same_url.status_code == 200, same_url.text
    stored = await _stored_ai_settings("headers@example.com")
    assert decrypt_secret(stored["text_custom_headers_encrypted"]["X-Gateway"]) == secret
    draft = draft_settings(
        User(ai_settings=stored),
        {
            "text_base_url": ai_server,
            "text_custom_headers": {"X-Gateway": mask},
        },
    )
    assert draft["text_custom_headers"]["X-Gateway"] == secret
    assert "••••" not in json.dumps(draft["text_custom_headers"])

    # A changed endpoint must not inherit the saved header through a placeholder.
    changed_url = await client.put(
        "/api/v1/settings/ai",
        json={
            "text_base_url": changed_base,
            "text_custom_headers": {"X-Gateway": mask},
        },
    )
    assert changed_url.status_code == 200, changed_url.text
    stored = await _stored_ai_settings("headers@example.com")
    assert "X-Gateway" not in stored["text_custom_headers_encrypted"]
    changed_draft = draft_settings(
        User(ai_settings=stored),
        {
            "text_base_url": changed_base,
            "text_custom_headers": {"X-Gateway": mask},
        },
    )
    assert changed_draft["text_custom_headers"] == {}

    replacement = "new-header-secret-5678"
    explicit = await client.put(
        "/api/v1/settings/ai", json={"text_custom_headers": {"X-Gateway": replacement}}
    )
    assert explicit.status_code == 200, explicit.text
    stored = await _stored_ai_settings("headers@example.com")
    assert decrypt_secret(stored["text_custom_headers_encrypted"]["X-Gateway"]) == replacement


async def test_ai_readiness_flags_track_provider_configuration(make_client, ai_server):
    client = await make_client()
    await register(client, "ready@example.com", "ready")
    initial = (await client.get("/api/v1/settings/ai")).json()
    assert initial["text_configured"] is False
    assert initial["audio_configured"] is False

    configured = await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": ai_server,
            "text_model": "gpt-test",
            "audio_provider": "openai_compatible_audio",
            "audio_base_url": ai_server,
            "audio_model": "whisper-test",
        },
    )
    assert configured.status_code == 200, configured.text
    assert configured.json()["text_configured"] is True
    assert configured.json()["audio_configured"] is True

    cleared = await client.put("/api/v1/settings/ai", json={"text_model": ""})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["text_configured"] is False
    assert cleared.json()["audio_configured"] is True


async def test_reprocess_without_configured_provider_returns_400(make_client):
    client = await make_client()
    await register(client, "no-provider@example.com", "no_provider")
    note = await _create_note(client, "Run AI with no provider")

    response = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["summary"]}
    )
    assert response.status_code == 400
    assert (
        response.json()["detail"]
        == "No AI provider is configured. Configure one in Settings → AI Providers first."
    )

    no_tasks = await client.post(f"/api/v1/notes/{note['id']}/reprocess", json={})
    assert no_tasks.status_code == 400


async def test_legacy_plaintext_headers_are_read_and_reencrypted(db):
    user = User(
        email="legacy@example.com",
        username="legacy",
        display_name="Legacy Headers",
        password_hash="unused",
        ai_settings={"text_custom_headers": {"X-Legacy": "legacy-secret-1234"}},
    )
    db.add(user)
    await db.flush()

    assert resolved_settings(user)["text_custom_headers"]["X-Legacy"] == "legacy-secret-1234"
    await update_settings(db, user, {"auto_title": False})
    assert "text_custom_headers" not in user.ai_settings
    token = user.ai_settings["text_custom_headers_encrypted"]["X-Legacy"]
    assert decrypt_secret(token) == "legacy-secret-1234"


async def test_models_endpoint_does_not_forward_headers_to_changed_base(make_client, ai_server):
    client = await make_client()
    await register(client, "models-headers@example.com", "models_headers")
    secret = "models-header-secret-1234"
    saved = await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": ai_server,
            "text_model": "mock-text",
            "text_custom_headers": {"X-Gateway": secret},
        },
    )
    assert saved.status_code == 200, saved.text
    mask = saved.json()["text_custom_headers"]["X-Gateway"]

    same_base = await client.post(
        "/api/v1/settings/ai/models",
        json={
            "kind": "text",
            "provider": "openai_compatible",
            "base_url": ai_server,
            "custom_headers": {"X-Gateway": mask},
        },
    )
    assert same_base.status_code == 200, same_base.text
    assert _header_value(mock_state.requests[-1], "X-Gateway") == secret

    changed_base = ai_server.replace("/v1", "/v2")
    changed = await client.post(
        "/api/v1/settings/ai/models",
        json={
            "kind": "text",
            "provider": "openai_compatible",
            "base_url": changed_base,
            "custom_headers": {"X-Gateway": mask},
        },
    )
    assert changed.status_code == 200, changed.text
    assert _header_value(mock_state.requests[-1], "X-Gateway") is None
