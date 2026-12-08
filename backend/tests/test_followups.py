import base64
import json

from app.ai.prompts import build_enrichment_prompt
from app.config import get_settings
from app.db.base import SessionLocal

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"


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


async def test_pin_limit_and_feed_separation(make_client):
    client = await make_client()
    await register(client, "pin@example.com", "pinner")

    notes = []
    for index in range(4):
        response = await create_note(client, {"body": f"note {index}"})
        assert response.status_code == 201, response.text
        notes.append(response.json())

    for note in notes[:3]:
        pinned = await client.patch(f"/api/v1/notes/{note['id']}", json={"pinned": True})
        assert pinned.status_code == 200, pinned.text
        assert pinned.json()["pinned_at"]

    fourth = await client.patch(f"/api/v1/notes/{notes[3]['id']}", json={"pinned": True})
    assert fourth.status_code == 409
    assert "3" in fourth.json()["detail"]

    feed = (await client.get("/api/v1/notes")).json()
    assert {note["id"] for note in feed["pinned"]} == {note["id"] for note in notes[:3]}
    assert [note["id"] for note in feed["items"]] == [notes[3]["id"]]

    with_pinned = (await client.get("/api/v1/notes", params={"include_pinned": False})).json()
    assert len(with_pinned["items"]) == 4
    assert with_pinned["pinned"] == []

    assert (
        await client.patch(f"/api/v1/notes/{notes[0]['id']}", json={"pinned": False})
    ).status_code == 200
    replacement = await client.patch(
        f"/api/v1/notes/{notes[3]['id']}", json={"pinned": True}
    )
    assert replacement.status_code == 200
    feed = (await client.get("/api/v1/notes")).json()
    assert len(feed["pinned"]) == 3


async def test_attachment_listing_and_filters(make_client):
    alice = await make_client()
    bob = await make_client()
    await register(alice, "attach@example.com", "attach")
    await register(bob, "attachb@example.com", "attachb")

    note = (
        await create_note(
            alice,
            {"body": "media"},
            files=[
                ("files", ("pixel.png", PNG, "image/png")),
                ("files", ("doc.pdf", PDF, "application/pdf")),
            ],
        )
    ).json()

    listing = (await alice.get("/api/v1/attachments")).json()["items"]
    assert len(listing) == 2
    assert {item["kind"] for item in listing} == {"image", "document"}
    assert all(item["note"]["id"] == note["id"] for item in listing)

    images = (await alice.get("/api/v1/attachments", params={"kind": "image"})).json()[
        "items"
    ]
    assert len(images) == 1
    assert images[0]["kind"] == "image"
    assert images[0]["thumb_url"]

    assert (await bob.get("/api/v1/attachments")).json()["items"] == []


async def test_prompt_requires_english_and_novel_tags():
    messages = build_enrichment_prompt(
        "დღეს ვიყავი თბილისში",
        None,
        {"title": True, "summary": True, "tags": True},
        ["travel", "work"],
    )
    system = messages[0]["content"].lower()
    assert "english" in system
    assert "georgian" in system
    assert "2 to 5" in system or "2–5" in system
    assert "whole existing-tag list" in system
    assert "new, specific tags" in system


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
    from sqlalchemy import select

    from app.db.models import User
    from app.security.crypto import decrypt_secret
    from app.security.sessions import hash_session_token

    settings = get_settings()
    monkeypatch.setattr(settings, "telegram_bot_token", "")
    monkeypatch.setattr(
        "app.api.v1.integrations.fetch_bot_username",
        lambda token=None: _fake_bot_username(token),
    )

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr(
        "app.api.v1.integrations.bot_manager.start_user_bot", noop
    )
    monkeypatch.setattr(
        "app.api.v1.integrations.bot_manager.stop_user_bot", noop
    )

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


async def _fake_bot_username(token: str | None = None) -> str:
    if token and token.startswith("123456:"):
        return "alice_journal_bot"
    return "server_journal_bot"
