"""Space membership, role permissions and space-owned media lifecycle."""

from __future__ import annotations

import uuid
from pathlib import Path

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import Attachment, Note
from tests.helpers import create_note, png_bytes, register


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
    joined = await editor.post(f"/api/v1/spaces/join/{space['invite_code']}")
    assert joined.status_code == 200 and joined.json()["role"] == "editor"
    assert (await viewer.post(f"/api/v1/spaces/join/{space['invite_code']}")).status_code == 200

    owner_note = (await create_note(owner, {"body": "owner note", "space_id": space_id})).json()
    editor_note = (
        await create_note(editor, {"body": "Shared note /date tomorrow", "space_id": space_id})
    ).json()
    viewer_note = (await create_note(viewer, {"body": "viewer note", "space_id": space_id})).json()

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
    assert (await outsider.get("/api/v1/notes", params={"space_id": space_id})).status_code == 404
    assert (await outsider.get(f"/api/v1/spaces/{space_id}")).status_code == 404
    assert (await outsider.get(f"/api/v1/spaces/{space_id}/members")).status_code == 404
    assert (
        await outsider.get("/api/v1/attachments", params={"space_id": space_id})
    ).status_code == 404

    # Writes: owners may modify any note; editors only their own; viewers never.
    assert (
        await owner.patch(f"/api/v1/notes/{editor_note['id']}", json={"title": "Owner edited"})
    ).status_code == 200
    assert (
        await editor.patch(f"/api/v1/notes/{editor_note['id']}", json={"title": "Editor edited"})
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
    assert (await create_note(viewer, {"body": "nope", "space_id": space_id})).status_code == 403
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
        await editor.patch(f"/api/v1/comments/{comment.json()['id']}", json={"body": "hijacked"})
    ).status_code == 403
    assert (
        await viewer.patch(f"/api/v1/comments/{comment.json()['id']}", json={"body": "edited"})
    ).status_code == 200
    assert (
        await viewer.post(
            f"/api/v1/notes/{owner_note['id']}/attachments",
            files=[("files", ("viewer.png", png_bytes(), "image/png"))],
        )
    ).status_code == 403
    assert (
        await editor.post(
            f"/api/v1/notes/{owner_note['id']}/attachments",
            files=[("files", ("editor.png", png_bytes(), "image/png"))],
        )
    ).status_code == 403
    upload = await owner.post(
        f"/api/v1/notes/{owner_note['id']}/attachments",
        files=[("files", ("owner.png", png_bytes(), "image/png"))],
    )
    assert upload.status_code == 200, upload.text
    attachment_id = upload.json()[0]["id"]
    assert (await viewer.get(f"/api/v1/attachments/{attachment_id}")).status_code == 200
    assert (await outsider.get(f"/api/v1/attachments/{attachment_id}")).status_code == 404

    # Owner-only space administration.
    assert (
        await editor.patch(f"/api/v1/spaces/{space_id}", json={"name": "Renamed"})
    ).status_code == 403
    assert (await viewer.patch(f"/api/v1/spaces/{space_id}", json={"name": "x"})).status_code == 403
    assert (await viewer.delete(f"/api/v1/spaces/{space_id}")).status_code == 403
    assert (await editor.get(f"/api/v1/spaces/{space_id}/members")).status_code == 200
    members = (await owner.get(f"/api/v1/spaces/{space_id}/members")).json()
    viewer_member = next(m for m in members if m["username"] == "space_viewer")
    assert viewer_member["user_id"] == viewer_user["id"]

    # Soft-deleted notes are restorable by the author or space owner only.
    trash_note = (await create_note(owner, {"body": "trash me", "space_id": space_id})).json()
    assert (await editor.delete(f"/api/v1/notes/{trash_note['id']}")).status_code == 403
    assert (await owner.delete(f"/api/v1/notes/{trash_note['id']}")).status_code == 200
    assert (await viewer.post(f"/api/v1/notes/{trash_note['id']}/restore")).status_code == 403
    assert (await editor.post(f"/api/v1/notes/{trash_note['id']}/restore")).status_code == 403
    restored = await owner.post(f"/api/v1/notes/{trash_note['id']}/restore")
    assert restored.status_code == 200
    assert restored.json()["deleted_at"] is None


async def test_space_delete_removes_notes_attachments_and_media(make_client):
    client = await make_client()
    await register(client, "space-delete@example.com", "space_delete")
    space = (await client.post("/api/v1/spaces", json={"name": "Throwaway"})).json()
    note = (
        await create_note(
            client,
            {"body": "attached", "space_id": space["id"]},
            files=[("files", ("space.png", png_bytes(), "image/png"))],
        )
    ).json()
    attachment = note["attachments"][0]
    media_root = Path(get_settings().media_dir)
    async with SessionLocal() as session:
        row = await session.get(Attachment, uuid.UUID(attachment["id"]))
        assert row is not None
        original = media_root / row.storage_key
        thumb = media_root / (row.thumb_storage_key or "")
    assert original.is_file() and thumb.is_file()

    deleted = await client.delete(f"/api/v1/spaces/{space['id']}")
    assert deleted.status_code == 200
    assert not original.exists()
    assert not thumb.exists()
    assert (await client.get(f"/api/v1/spaces/{space['id']}")).status_code == 404
    async with SessionLocal() as session:
        assert await session.get(Note, uuid.UUID(note["id"])) is None
        assert await session.get(Attachment, uuid.UUID(attachment["id"])) is None
