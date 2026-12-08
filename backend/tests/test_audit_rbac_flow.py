"""Tenant isolation and the owner/editor/viewer space permission matrix."""
from __future__ import annotations

import base64
import json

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


async def test_unauthenticated_and_cross_tenant_requests(make_client):
    anonymous = await make_client()
    assert (await anonymous.get("/api/v1/notes")).status_code == 401
    assert (await anonymous.get("/api/v1/admin/stats")).status_code == 401
    assert (await anonymous.post("/api/v1/auth/login", json={})).status_code == 422

    alice = await make_client()
    bob = await make_client()
    await register(alice, "alice-rbac@example.com", "alice_rbac")
    await register(bob, "bob-rbac@example.com", "bob_rbac")

    note = await create_note(
        alice,
        {"body": "Alice private", "tags": ["alice"]},
        files=[("files", ("alice.png", PNG, "image/png"))],
    )
    assert note.status_code == 201, note.text
    body = note.json()
    attachment_id = body["attachments"][0]["id"]
    assert (await anonymous.get(f"/api/v1/notes/{body['id']}")).status_code == 401
    assert (await bob.get(f"/api/v1/notes/{body['id']}")).status_code == 404
    assert (
        await bob.patch(f"/api/v1/notes/{body['id']}", json={"body": "changed"})
    ).status_code == 404
    assert (await bob.delete(f"/api/v1/notes/{body['id']}")).status_code == 404
    assert (await bob.get(f"/api/v1/attachments/{attachment_id}")).status_code == 404
    assert (await bob.get(f"/api/v1/notes/{body['id']}/comments")).status_code == 404
    assert (await bob.post(f"/api/v1/notes/{body['id']}/restore")).status_code == 404
    assert (await bob.delete(f"/api/v1/notes/{body['id']}/permanent")).status_code == 404
    assert (await bob.get("/api/v1/notes")).json()["items"] == []
    assert (await bob.get("/api/v1/tags")).json() == []


async def test_space_role_matrix_for_notes_comments_media_and_trash(make_client):
    owner = await make_client()
    editor = await make_client()
    viewer = await make_client()
    outsider = await make_client()
    await register(owner, "space-owner@example.com", "space_owner")
    await register(editor, "space-editor@example.com", "space_editor")
    viewer_user = await register(viewer, "space-viewer@example.com", "space_viewer")
    await register(outsider, "space-outsider@example.com", "space_outsider")

    space = (await owner.post("/api/v1/spaces", json={"name": "Household"})).json()
    space_id = space["id"]
    assert (await editor.post(f"/api/v1/spaces/join/{space['invite_code']}")).status_code == 200
    assert (await viewer.post(f"/api/v1/spaces/join/{space['invite_code']}")).status_code == 200

    owner_note = (
        await create_note(owner, {"body": "owner note", "space_id": space_id})
    ).json()
    editor_note = (
        await create_note(editor, {"body": "editor note", "space_id": space_id})
    ).json()
    viewer_note = (
        await create_note(viewer, {"body": "viewer note", "space_id": space_id})
    ).json()

    demote = await owner.patch(
        f"/api/v1/spaces/{space_id}/members/{viewer_user['id']}", json={"role": "viewer"}
    )
    assert demote.status_code == 200
    assert demote.json()["role"] == "viewer"

    note_ids = [owner_note["id"], editor_note["id"], viewer_note["id"]]
    for client in (owner, editor, viewer):
        for note_id in note_ids:
            assert (await client.get(f"/api/v1/notes/{note_id}")).status_code == 200
        listing = await client.get("/api/v1/notes", params={"space_id": space_id})
        assert listing.status_code == 200
        assert {item["id"] for item in listing.json()["items"]} == set(note_ids)
        assert (await client.get(f"/api/v1/spaces/{space_id}")).status_code == 200
    for note_id in note_ids:
        assert (await outsider.get(f"/api/v1/notes/{note_id}")).status_code == 404
    assert (
        await outsider.get("/api/v1/notes", params={"space_id": space_id})
    ).status_code == 404
    assert (await outsider.get(f"/api/v1/spaces/{space_id}")).status_code == 404
    assert (await outsider.get(f"/api/v1/spaces/{space_id}/members")).status_code == 404
    assert (
        await outsider.get("/api/v1/attachments", params={"space_id": space_id})
    ).status_code == 404

    # Writes: owners may modify any note; editors only their own; viewers never.
    assert (
        await owner.patch(
            f"/api/v1/notes/{editor_note['id']}", json={"title": "Owner edited"}
        )
    ).status_code == 200
    assert (
        await editor.patch(
            f"/api/v1/notes/{editor_note['id']}", json={"title": "Editor edited"}
        )
    ).status_code == 200
    assert (
        await editor.patch(f"/api/v1/notes/{owner_note['id']}", json={"title": "Nope"})
    ).status_code == 403
    assert (
        await editor.patch(f"/api/v1/notes/{viewer_note['id']}", json={"title": "Nope"})
    ).status_code == 403
    assert (
        await viewer.patch(f"/api/v1/notes/{viewer_note['id']}", json={"title": "Nope"})
    ).status_code == 403
    assert (await viewer.delete(f"/api/v1/notes/{viewer_note['id']}")).status_code == 403
    assert (await editor.delete(f"/api/v1/notes/{viewer_note['id']}")).status_code == 403
    editor_own = (
        await create_note(editor, {"body": "editor own delete", "space_id": space_id})
    ).json()
    assert (await editor.delete(f"/api/v1/notes/{editor_own['id']}")).status_code == 200
    assert (await owner.delete(f"/api/v1/notes/{editor_note['id']}")).status_code == 200

    # Viewers may read and comment, but cannot attach to somebody else's note.
    comment = await viewer.post(
        f"/api/v1/notes/{owner_note['id']}/comments", json={"body": "looks good"}
    )
    assert comment.status_code == 201, comment.text
    editor_comment = await editor.post(
        f"/api/v1/notes/{owner_note['id']}/comments", json={"body": "editor comment"}
    )
    assert editor_comment.status_code == 201
    assert (
        await editor.patch(
            f"/api/v1/comments/{comment.json()['id']}", json={"body": "hijacked"}
        )
    ).status_code == 403
    assert (
        await viewer.patch(
            f"/api/v1/comments/{comment.json()['id']}", json={"body": "edited"}
        )
    ).status_code == 200
    assert (
        await viewer.post(
            f"/api/v1/notes/{owner_note['id']}/attachments",
            files=[("files", ("viewer.png", PNG, "image/png"))],
        )
    ).status_code == 403
    assert (
        await editor.post(
            f"/api/v1/notes/{owner_note['id']}/attachments",
            files=[("files", ("editor.png", PNG, "image/png"))],
        )
    ).status_code == 403
    upload = await owner.post(
        f"/api/v1/notes/{owner_note['id']}/attachments",
        files=[("files", ("owner.png", PNG, "image/png"))],
    )
    assert upload.status_code == 200, upload.text
    attachment_id = upload.json()[0]["id"]
    assert (await viewer.get(f"/api/v1/attachments/{attachment_id}")).status_code == 200
    assert (await outsider.get(f"/api/v1/attachments/{attachment_id}")).status_code == 404

    # Owner-only space administration.
    assert (
        await editor.patch(f"/api/v1/spaces/{space_id}", json={"name": "Renamed"})
    ).status_code == 403
    assert (await viewer.delete(f"/api/v1/spaces/{space_id}")).status_code == 403
    assert (await editor.get(f"/api/v1/spaces/{space_id}/members")).status_code == 200

    # Soft-deleted notes are restorable by the author or space owner only.
    trash_note = (
        await create_note(owner, {"body": "trash me", "space_id": space_id})
    ).json()
    assert (await editor.delete(f"/api/v1/notes/{trash_note['id']}")).status_code == 403
    assert (await owner.delete(f"/api/v1/notes/{trash_note['id']}")).status_code == 200
    assert (await viewer.post(f"/api/v1/notes/{trash_note['id']}/restore")).status_code == 403
    assert (await editor.post(f"/api/v1/notes/{trash_note['id']}/restore")).status_code == 403
    restored = await owner.post(f"/api/v1/notes/{trash_note['id']}/restore")
    assert restored.status_code == 200
    assert restored.json()["deleted_at"] is None
