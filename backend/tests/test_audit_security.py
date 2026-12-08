"""P0 authentication/session/registration security behaviour."""
from __future__ import annotations

import base64
import json

import pytest

from app.config import get_settings
from app.security.rate_limit import reset_rate_limits

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


async def register(client, email: str, username: str, invite_token: str | None = None):
    payload = {
        "email": email,
        "username": username,
        "password": "password123",
        "display_name": username.title(),
    }
    if invite_token is not None:
        payload["invite_token"] = invite_token
    return await client.post("/api/v1/auth/register", json=payload)


async def create_note(client, payload: dict, files: list | None = None):
    return await client.post(
        "/api/v1/notes", data={"payload": json.dumps(payload)}, files=files or []
    )


@pytest.fixture(autouse=True)
def _clean_rate_limits():
    reset_rate_limits()
    yield
    reset_rate_limits()


async def test_logout_revokes_server_session_and_login_issues_a_new_one(make_client):
    client = await make_client()
    assert (await register(client, "session@example.com", "session")).status_code == 201

    assert (await client.get("/api/v1/me")).status_code == 200
    old_cookie = client.cookies.get("journal_session")
    assert old_cookie

    logout = await client.post("/api/v1/auth/logout")
    assert logout.status_code == 200
    assert (await client.get("/api/v1/me")).status_code == 401

    # The cookie itself must no longer authenticate: the row is gone server-side.
    replay = await make_client()
    replay.headers["cookie"] = f"journal_session={old_cookie}"
    assert (await replay.get("/api/v1/me")).status_code == 401

    relogin = await client.post(
        "/api/v1/auth/login",
        json={"email_or_username": "session@example.com", "password": "password123"},
    )
    assert relogin.status_code == 200, relogin.text
    new_cookie = client.cookies.get("journal_session")
    assert new_cookie and new_cookie != old_cookie
    assert (await client.get("/api/v1/me")).status_code == 200


async def test_session_listing_revoke_single_and_revoke_others(make_client):
    first = await make_client()
    second = await make_client()
    assert (await register(first, "devices@example.com", "devices")).status_code == 201
    assert (
        await second.post(
            "/api/v1/auth/login",
            json={"email_or_username": "devices", "password": "password123"},
        )
    ).status_code == 200

    sessions = (await first.get("/api/v1/me/sessions")).json()
    assert len(sessions) == 2
    assert sum(1 for item in sessions if item["is_current"]) == 1
    current = next(item for item in sessions if item["is_current"])
    other = next(item for item in sessions if not item["is_current"])

    revoked = await first.delete(f"/api/v1/me/sessions/{other['id']}")
    assert revoked.status_code == 200
    assert (await second.get("/api/v1/me")).status_code == 401
    assert (await first.get("/api/v1/me")).status_code == 200

    assert (
        await second.post(
            "/api/v1/auth/login",
            json={"email_or_username": "devices@example.com", "password": "password123"},
        )
    ).status_code == 200
    revoked_others = await first.post("/api/v1/me/sessions/revoke-others")
    assert revoked_others.status_code == 200
    assert revoked_others.json()["revoked"] >= 1
    assert (await second.get("/api/v1/me")).status_code == 401
    assert (await first.get("/api/v1/me")).status_code == 200
    assert (await first.delete(f"/api/v1/me/sessions/{'a' * 64}")).status_code == 404
    assert (await first.delete(f"/api/v1/me/sessions/{current['id']}")).status_code == 200
    assert (await first.get("/api/v1/me")).status_code == 401


async def test_change_password_revokes_other_sessions(make_client):
    first = await make_client()
    second = await make_client()
    assert (await register(first, "rotate@example.com", "rotate")).status_code == 201
    assert (
        await second.post(
            "/api/v1/auth/login",
            json={"email_or_username": "rotate@example.com", "password": "password123"},
        )
    ).status_code == 200

    changed = await first.post(
        "/api/v1/auth/change-password",
        json={"current_password": "password123", "new_password": "newpassword123"},
    )
    assert changed.status_code == 200, changed.text
    assert (await second.get("/api/v1/me")).status_code == 401
    assert (await first.get("/api/v1/me")).status_code == 200
    old_login = await second.post(
        "/api/v1/auth/login",
        json={"email_or_username": "rotate", "password": "password123"},
    )
    assert old_login.status_code == 401
    new_login = await second.post(
        "/api/v1/auth/login",
        json={"email_or_username": "rotate", "password": "newpassword123"},
    )
    assert new_login.status_code == 200


async def test_inactive_user_sessions_are_revoked_and_login_is_forbidden(make_client):
    admin = await make_client()
    member = await make_client()
    admin_user = (await register(admin, "admin@example.com", "adminuser")).json()
    member_user = (await register(member, "member@example.com", "memberuser")).json()
    assert admin_user["is_admin"] is True
    assert member_user["is_admin"] is False
    assert (await member.get("/api/v1/me")).status_code == 200

    disabled = await admin.patch(
        f"/api/v1/admin/users/{member_user['id']}", json={"is_active": False}
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["is_active"] is False
    assert disabled.json()["disabled_at"] is not None
    assert (await member.get("/api/v1/me")).status_code == 401
    blocked = await member.post(
        "/api/v1/auth/login",
        json={"email_or_username": "member@example.com", "password": "password123"},
    )
    assert blocked.status_code == 403
    assert "disabled" in blocked.json()["detail"].lower()

    enabled = await admin.patch(
        f"/api/v1/admin/users/{member_user['id']}", json={"is_active": True}
    )
    assert enabled.status_code == 200
    assert enabled.json()["disabled_at"] is None
    login = await member.post(
        "/api/v1/auth/login",
        json={"email_or_username": "member@example.com", "password": "password123"},
    )
    assert login.status_code == 200


async def test_disabled_registration_requires_single_use_invite(make_client):
    admin = await make_client()
    assert (await register(admin, "owner@example.com", "owner")).json()["is_admin"] is True
    settings = await admin.put(
        "/api/v1/admin/settings", json={"allow_registration": False}
    )
    assert settings.status_code == 200
    assert settings.json()["allow_registration"] is False

    blocked = await make_client()
    denied = await register(blocked, "blocked@example.com", "blocked")
    assert denied.status_code == 403
    assert "invite" in denied.json()["detail"].lower()

    invite = await admin.post("/api/v1/admin/invites", json={"max_uses": 1})
    assert invite.status_code == 201, invite.text
    invite_body = invite.json()
    assert invite_body["uses_count"] == 0
    assert invite_body["token"]
    assert invite_body["token"] in invite_body["link"]

    invitee = await make_client()
    accepted = await register(
        invitee, "invitee@example.com", "invitee", invite_body["token"]
    )
    assert accepted.status_code == 201, accepted.text
    assert accepted.json()["is_admin"] is False

    reused = await make_client()
    assert (
        await register(reused, "reused@example.com", "reused", invite_body["token"])
    ).status_code == 403

    listed = await admin.get("/api/v1/admin/invites")
    assert listed.status_code == 200
    stored = next(item for item in listed.json() if item["id"] == invite_body["id"])
    assert stored["uses_count"] == 1

    revoked_invite = await admin.post("/api/v1/admin/invites", json={"max_uses": 5})
    revoked_id = revoked_invite.json()["id"]
    assert (await admin.delete(f"/api/v1/admin/invites/{revoked_id}")).status_code == 200
    revoked_use = await make_client()
    assert (
        await register(
            revoked_use, "revoked@example.com", "revoked", revoked_invite.json()["token"]
        )
    ).status_code == 403

    reopened = await admin.put(
        "/api/v1/admin/settings", json={"allow_registration": True}
    )
    assert reopened.json()["allow_registration"] is True
    open_client = await make_client()
    assert (await register(open_client, "open@example.com", "openuser")).status_code == 201


async def test_login_rate_limit_returns_429_and_isolates_accounts(make_client, monkeypatch):
    client = await make_client()
    assert (await register(client, "limited@example.com", "limiteduser")).status_code == 201

    monkeypatch.setattr(get_settings(), "auth_rate_limit_per_minute", 2)
    reset_rate_limits()
    for _ in range(2):
        attempt = await client.post(
            "/api/v1/auth/login",
            json={"email_or_username": "limited@example.com", "password": "wrong-password"},
        )
        assert attempt.status_code == 401
    blocked = await client.post(
        "/api/v1/auth/login",
        json={"email_or_username": "limited@example.com", "password": "wrong-password"},
    )
    assert blocked.status_code == 429
    assert blocked.headers["retry-after"].isdigit()

    other_account = await client.post(
        "/api/v1/auth/login",
        json={"email_or_username": "someone@example.com", "password": "wrong-password"},
    )
    assert other_account.status_code == 401

    still_blocked = await client.post(
        "/api/v1/auth/login",
        json={"email_or_username": "LIMITED@example.com", "password": "password123"},
    )
    assert still_blocked.status_code == 429


async def test_personal_note_cross_user_operations_are_not_found(make_client):
    alice = await make_client()
    bob = await make_client()
    assert (await register(alice, "alice@example.com", "alice")).status_code == 201
    assert (await register(bob, "bob@example.com", "bob")).status_code == 201

    note_response = await create_note(
        alice,
        {"body": "Alice private note", "tags": ["private"]},
        files=[("files", ("pixel.png", PNG, "image/png"))],
    )
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()
    attachment = note["attachments"][0]
    comment = await alice.post(
        f"/api/v1/notes/{note['id']}/comments", json={"body": "private comment"}
    )
    assert comment.status_code == 201

    assert (await bob.get(f"/api/v1/notes/{note['id']}")).status_code == 404
    assert (
        await bob.patch(f"/api/v1/notes/{note['id']}", json={"title": "stolen"})
    ).status_code == 404
    assert (await bob.delete(f"/api/v1/notes/{note['id']}")).status_code == 404
    assert (await bob.get(f"/api/v1/attachments/{attachment['id']}")).status_code == 404
    assert (
        await bob.get(f"/api/v1/attachments/{attachment['id']}", params={"variant": "thumb"})
    ).status_code == 404
    assert (await bob.delete(f"/api/v1/attachments/{attachment['id']}")).status_code == 404
    more_file = await bob.post(
        f"/api/v1/notes/{note['id']}/attachments",
        files=[("files", ("other.png", PNG, "image/png"))],
    )
    assert more_file.status_code == 404
    assert (await bob.get(f"/api/v1/notes/{note['id']}/comments")).status_code == 404
    assert (
        await bob.post(f"/api/v1/notes/{note['id']}/comments", json={"body": "hi"})
    ).status_code == 404
    assert (await bob.post(f"/api/v1/notes/{note['id']}/restore")).status_code == 404
    assert (await bob.delete(f"/api/v1/notes/{note['id']}/permanent")).status_code == 404

    assert (await bob.get("/api/v1/notes")).json()["items"] == []
    assert (await bob.get("/api/v1/attachments")).json()["items"] == []
    assert (await bob.get("/api/v1/tags")).json() == []
    assert (await bob.get("/api/v1/notes/trash")).json()["items"] == []
    assert (await bob.get("/api/v1/reviews")).json()["items"] == []
    assert (await alice.get(f"/api/v1/notes/{note['id']}")).status_code == 200
