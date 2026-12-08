"""Telegram pairing and per-user bot token lifecycle."""

from __future__ import annotations

from sqlalchemy import select

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import User
from app.security.crypto import decrypt_secret
from app.security.sessions import hash_session_token
from tests.helpers import register


def _fake_bot_username(token: str | None = None) -> str:
    if token and token.startswith("123456:"):
        return "alice_journal_bot"
    return "server_journal_bot"


async def test_telegram_pairing_endpoints(make_client, monkeypatch):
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


async def test_telegram_pair_code_requires_token(make_client, monkeypatch):
    client = await make_client()
    await register(client, "telegram2@example.com", "telegram2")

    status = (await client.get("/api/v1/integrations/telegram")).json()
    assert status["bot_configured"] is False
    assert status["bot_source"] == "none"
    response = await client.post("/api/v1/integrations/telegram/pair-code")
    assert response.status_code == 400
    assert "No Telegram bot" in response.json()["detail"]

    settings = get_settings()
    monkeypatch.setattr(settings, "telegram_bot_token", "123:test-token")

    async def fake_username(token: str | None = None) -> str:
        return "journal_test_bot"

    monkeypatch.setattr("app.api.v1.integrations.fetch_bot_username", fake_username)
    status = (await client.get("/api/v1/integrations/telegram")).json()
    assert status["bot_configured"] is True
    assert status["bot_source"] == "server"
    assert status["bot_username"] == "journal_test_bot"

    pair = await client.post("/api/v1/integrations/telegram/pair-code")
    assert pair.status_code == 200, pair.text
    body = pair.json()
    assert body["bot_username"] == "journal_test_bot"
    assert body["deep_link"] == f"https://t.me/journal_test_bot?start={body['code']}"


async def test_user_bot_token_lifecycle(make_client, monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "telegram_bot_token", "")

    async def fake_username(token: str | None = None) -> str:
        return _fake_bot_username(token)

    monkeypatch.setattr("app.api.v1.integrations.fetch_bot_username", fake_username)

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr("app.api.v1.integrations.bot_manager.start_user_bot", noop)
    monkeypatch.setattr("app.api.v1.integrations.bot_manager.stop_user_bot", noop)

    alice = await make_client()
    bob = await make_client()
    await register(alice, "botowner@example.com", "botowner")
    await register(bob, "botother@example.com", "botother")

    token = "123456:abcdefghijklmnopqrstuvwxyzABCDE"
    saved = await alice.put("/api/v1/integrations/telegram/bot", json={"token": token})
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["bot_source"] == "user"
    assert body["user_bot_configured"] is True
    assert body["bot_username"] == "alice_journal_bot"
    assert body["bot_token_masked"].endswith(token[-4:])

    async with SessionLocal() as session:
        user = (
            await session.execute(select(User).where(User.email == "botowner@example.com"))
        ).scalar_one()
        assert user.telegram_bot_token_encrypted != token
        assert decrypt_secret(user.telegram_bot_token_encrypted) == token
        assert user.telegram_bot_token_hash == hash_session_token(token)
        assert user.telegram_bot_username == "alice_journal_bot"

    pair = await alice.post("/api/v1/integrations/telegram/pair-code")
    assert pair.status_code == 200, pair.text
    assert pair.json()["deep_link"].startswith("https://t.me/alice_journal_bot?start=")

    duplicate = await bob.put("/api/v1/integrations/telegram/bot", json={"token": token})
    assert duplicate.status_code == 409

    removed = await alice.delete("/api/v1/integrations/telegram/bot")
    assert removed.status_code == 200
    status = (await alice.get("/api/v1/integrations/telegram")).json()
    assert status["bot_source"] == "none"
    assert status["user_bot_configured"] is False
    async with SessionLocal() as session:
        user = (
            await session.execute(select(User).where(User.email == "botowner@example.com"))
        ).scalar_one()
        assert user.telegram_bot_token_encrypted is None
        assert user.telegram_bot_token_hash is None
        assert user.telegram_user_id is None
