"""Tag CRUD, note-tag assignment and comment permissions."""

from __future__ import annotations

from tests.helpers import create_note, register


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
    await owner.patch(f"/api/v1/spaces/{space['id']}/members/{viewer_id}", json={"role": "viewer"})

    note_response = await create_note(owner, {"body": "Note", "space_id": space["id"]})
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()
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


async def test_manual_note_tags_independent_of_body(make_client):
    alice = await make_client()
    bob = await make_client()
    await register(alice, "tagalice@example.com", "tagalice")
    await register(bob, "tagbob@example.com", "tagbob")

    note_response = await create_note(alice, {"body": "no hashtags here"})
    assert note_response.status_code == 201, note_response.text
    note = note_response.json()
    created_tag = (await alice.post("/api/v1/tags", json={"name": "manual"})).json()

    added = await alice.post(f"/api/v1/notes/{note['id']}/tags", json={"tag_id": created_tag["id"]})
    assert added.status_code == 200, added.text
    assert [tag["name"] for tag in added.json()["tags"]] == ["manual"]

    by_name = await alice.post(f"/api/v1/notes/{note['id']}/tags", json={"name": "fresh-tag"})
    assert by_name.status_code == 200
    assert {tag["name"] for tag in by_name.json()["tags"]} == {"manual", "fresh-tag"}

    removed = await alice.delete(f"/api/v1/notes/{note['id']}/tags/{created_tag['id']}")
    assert removed.status_code == 200
    assert [tag["name"] for tag in removed.json()["tags"]] == ["fresh-tag"]

    foreign_tag = (await bob.post("/api/v1/tags", json={"name": "foreign"})).json()
    denied = await alice.post(
        f"/api/v1/notes/{note['id']}/tags", json={"tag_id": foreign_tag["id"]}
    )
    assert denied.status_code == 404


async def test_duplicate_tag_attachments_are_idempotent_and_scoped(make_client):
    alice = await make_client()
    bob = await make_client()
    await register(alice, "dup-tags@example.com", "dup_tags")
    await register(bob, "other-tags@example.com", "other_tags")

    response = await create_note(alice, {"body": "duplicate tags", "tags": ["Dup", "dup", "DUP"]})
    assert response.status_code == 201, response.text
    note = response.json()
    assert len(note["tags"]) == 1
    tag = note["tags"][0]
    assert tag["slug"] == "dup"

    by_name = await alice.post(f"/api/v1/notes/{note['id']}/tags", json={"name": "dup"})
    assert by_name.status_code == 200
    assert len(by_name.json()["tags"]) == 1
    by_id = await alice.post(f"/api/v1/notes/{note['id']}/tags", json={"tag_id": tag["id"]})
    assert by_id.status_code == 200
    assert len(by_id.json()["tags"]) == 1

    duplicate = await alice.post("/api/v1/tags", json={"name": "DUP"})
    assert duplicate.status_code == 409

    other = await bob.post("/api/v1/tags", json={"name": "dup"})
    assert other.status_code == 201
    response2 = await create_note(bob, {"body": "bob dup", "tags": ["dup"]})
    assert response2.status_code == 201, response2.text
    bob_note = response2.json()
    assert bob_note["tags"][0]["id"] != tag["id"]
