"""Uploads, validation, search filters, trash and export/import round trips."""
from __future__ import annotations

import base64
import json
import uuid
from pathlib import Path

from sqlalchemy import func, select

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import Attachment, Note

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


def ids(items: list[dict]) -> set[str]:
    return {item["id"] for item in items}


async def test_fts_tag_date_pinned_and_location_filters(make_client):
    client = await make_client()
    await register(client, "filters@example.com", "filters")

    first = (
        await create_note(
            client,
            {
                "body": "rocket launch alpha",
                "entry_date": "2026-03-15",
                "tags": ["work", "urgent"],
            },
        )
    ).json()
    second = (
        await create_note(
            client,
            {
                "body": "garden beta",
                "entry_date": "2026-04-01",
                "tags": ["work"],
                "location_name": "Tbilisi",
                "latitude": 41.7151,
                "longitude": 44.8271,
            },
        )
    ).json()
    third = (
        await create_note(
            client,
            {
                "body": "rocket gamma",
                "entry_date": "2026-04-02",
                "tags": ["urgent"],
            },
        )
    ).json()
    fourth = (
        await create_note(
            client, {"body": "delta unrelated", "entry_date": "2025-12-31"}
        )
    ).json()

    for note in (first, third):
        pinned = await client.patch(
            f"/api/v1/notes/{note['id']}", json={"pinned": True}
        )
        assert pinned.status_code == 200, pinned.text

    rocket = (await client.get("/api/v1/notes", params={"q": "rocket"})).json()["items"]
    assert ids(rocket) == {first["id"], third["id"]}
    phrase = (
        await client.get("/api/v1/notes", params={"q": "rocket launch"})
    ).json()["items"]
    assert ids(phrase) == {first["id"]}
    assert ids(
        (await client.get("/api/v1/notes", params={"q": "garden"})).json()["items"]
    ) == {second["id"]}

    both_tags = (
        await client.get("/api/v1/notes", params={"tags": "work,urgent"})
    ).json()["items"]
    assert ids(both_tags) == {first["id"]}
    single_tag = (
        await client.get("/api/v1/notes", params={"tag": "work"})
    ).json()["items"]
    assert ids(single_tag) == {first["id"], second["id"]}

    exact_date = (
        await client.get("/api/v1/notes", params={"date": "2026-04-01"})
    ).json()["items"]
    assert ids(exact_date) == {second["id"]}
    date_range = (
        await client.get(
            "/api/v1/notes",
            params={"date_from": "2026-04-01", "date_to": "2026-04-02"},
        )
    ).json()["items"]
    assert ids(date_range) == {second["id"], third["id"]}

    pinned_true = (
        await client.get("/api/v1/notes", params={"pinned": "true"})
    ).json()["items"]
    assert ids(pinned_true) == {first["id"], third["id"]}
    pinned_false = (
        await client.get("/api/v1/notes", params={"pinned": "false"})
    ).json()["items"]
    assert ids(pinned_false) == {second["id"], fourth["id"]}

    located = (
        await client.get("/api/v1/notes", params={"has_location": "true"})
    ).json()["items"]
    assert ids(located) == {second["id"]}
    unlocated = (
        await client.get("/api/v1/notes", params={"has_location": "false"})
    ).json()["items"]
    assert ids(unlocated) == {first["id"], third["id"], fourth["id"]}

    combined = (
        await client.get(
            "/api/v1/notes", params={"q": "rocket", "tags": "urgent"}
        )
    ).json()["items"]
    assert ids(combined) == {first["id"], third["id"]}


async def test_pin_cap_is_three_and_feed_separates_pinned(make_client):
    client = await make_client()
    await register(client, "pins@example.com", "pins")
    notes = []
    for index in range(4):
        response = await create_note(client, {"body": f"pin candidate {index}"})
        assert response.status_code == 201
        notes.append(response.json())

    for note in notes[:3]:
        pinned = await client.patch(f"/api/v1/notes/{note['id']}", json={"pinned": True})
        assert pinned.status_code == 200
        assert pinned.json()["pinned_at"]

    fourth = await client.patch(f"/api/v1/notes/{notes[3]['id']}", json={"pinned": True})
    assert fourth.status_code == 409
    assert "3" in fourth.json()["detail"]

    feed = (await client.get("/api/v1/notes")).json()
    assert ids(feed["pinned"]) == {note["id"] for note in notes[:3]}
    assert ids(feed["items"]) == {notes[3]["id"]}

    assert (
        await client.patch(f"/api/v1/notes/{notes[0]['id']}", json={"pinned": False})
    ).status_code == 200
    replacement = await client.patch(
        f"/api/v1/notes/{notes[3]['id']}", json={"pinned": True}
    )
    assert replacement.status_code == 200
    feed = (await client.get("/api/v1/notes")).json()
    assert len(feed["pinned"]) == 3


async def test_mime_spoofing_is_rejected(make_client):
    client = await make_client()
    await register(client, "spoof@example.com", "spoof")

    spoofed_png = await create_note(
        client,
        {"body": "spoofed image"},
        files=[("files", ("evil.png", b"<html><script>alert(1)</script>", "image/png"))],
    )
    assert spoofed_png.status_code == 415

    spoofed_pdf = await create_note(
        client,
        {"body": "spoofed pdf"},
        files=[("files", ("evil.pdf", b"this is not a pdf", "application/pdf"))],
    )
    assert spoofed_pdf.status_code == 415

    spoofed_text = await create_note(
        client,
        {"body": "spoofed text"},
        files=[("files", ("evil.txt", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "text/plain"))],
    )
    assert spoofed_text.status_code == 415

    rejected_svg = await create_note(
        client,
        {"body": "svg"},
        files=[("files", ("evil.svg", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "image/svg+xml"))],
    )
    assert rejected_svg.status_code == 415

    extension_only = await create_note(
        client,
        {"body": "extension only"},
        files=[("files", ("evil.png", b"plain words", "application/octet-stream"))],
    )
    assert extension_only.status_code == 415

    assert (await client.get("/api/v1/notes")).json()["items"] == []


async def test_max_file_count_and_max_size_limits(make_client, monkeypatch):
    client = await make_client()
    await register(client, "limits@example.com", "limits")
    settings = get_settings()
    monkeypatch.setattr(settings, "max_files_per_note", 2)

    too_many = await create_note(
        client,
        {"body": "three files"},
        files=[
            ("files", (f"file{index}.txt", b"plain text", "text/plain"))
            for index in range(3)
        ],
    )
    assert too_many.status_code == 422
    assert "at most 2" in too_many.json()["detail"]

    accepted = await create_note(
        client,
        {"body": "two files"},
        files=[
            ("files", ("a.txt", b"alpha", "text/plain")),
            ("files", ("b.txt", b"beta", "text/plain")),
        ],
    )
    assert accepted.status_code == 201, accepted.text
    note_id = accepted.json()["id"]

    third = await client.post(
        f"/api/v1/notes/{note_id}/attachments",
        files=[("files", ("c.txt", b"gamma", "text/plain"))],
    )
    assert third.status_code == 422

    monkeypatch.setattr(settings, "max_upload_mb", 1)
    too_big = await create_note(
        client,
        {"body": "too big"},
        files=[
            (
                "files",
                ("big.txt", b"x" * (1024 * 1024 + 1), "text/plain"),
            )
        ],
    )
    assert too_big.status_code == 413


async def test_png_upload_is_normalised_to_webp_with_thumbnail(make_client):
    client = await make_client()
    await register(client, "webp-audit@example.com", "webp_audit")
    response = await create_note(
        client,
        {"body": "image"},
        files=[("files", ("photo.png", PNG, "image/png"))],
    )
    assert response.status_code == 201, response.text
    attachment = response.json()["attachments"][0]
    assert attachment["kind"] == "image"
    assert attachment["mime_type"] == "image/webp"
    assert attachment["original_filename"] == "photo.png"
    assert attachment["thumb_url"]

    download = await client.get(attachment["url"])
    assert download.status_code == 200
    assert download.headers["content-type"].startswith("image/webp")
    assert download.content[:4] == b"RIFF"
    assert download.content[8:12] == b"WEBP"

    thumb = await client.get(attachment["url"], params={"variant": "thumb"})
    assert thumb.status_code == 200
    assert thumb.headers["content-type"].startswith("image/webp")
    async with SessionLocal() as session:
        row = await session.get(Attachment, uuid.UUID(attachment["id"]))
        assert row is not None
        assert row.storage_key.endswith(".webp")
        assert row.thumb_storage_key
        assert row.size_bytes == len(download.content)


async def test_duplicate_tag_attachments_are_idempotent_and_scoped(make_client):
    alice = await make_client()
    bob = await make_client()
    await register(alice, "dup-tags@example.com", "dup_tags")
    await register(bob, "other-tags@example.com", "other_tags")

    note = (
        await create_note(
            alice, {"body": "duplicate tags", "tags": ["Dup", "dup", "DUP"]}
        )
    ).json()
    assert len(note["tags"]) == 1
    tag = note["tags"][0]
    assert tag["slug"] == "dup"

    by_name = await alice.post(
        f"/api/v1/notes/{note['id']}/tags", json={"name": "dup"}
    )
    assert by_name.status_code == 200
    assert len(by_name.json()["tags"]) == 1
    by_id = await alice.post(
        f"/api/v1/notes/{note['id']}/tags", json={"tag_id": tag["id"]}
    )
    assert by_id.status_code == 200
    assert len(by_id.json()["tags"]) == 1

    duplicate = await alice.post("/api/v1/tags", json={"name": "DUP"})
    assert duplicate.status_code == 409

    other = await bob.post("/api/v1/tags", json={"name": "dup"})
    assert other.status_code == 201
    bob_note = (
        await create_note(bob, {"body": "bob dup", "tags": ["dup"]})
    ).json()
    assert bob_note["tags"][0]["id"] != tag["id"]


async def test_space_delete_removes_notes_attachments_and_media(make_client):
    client = await make_client()
    await register(client, "space-delete@example.com", "space_delete")
    space = (await client.post("/api/v1/spaces", json={"name": "Throwaway"})).json()
    note = (
        await create_note(
            client,
            {"body": "attached", "space_id": space["id"]},
            files=[("files", ("space.png", PNG, "image/png"))],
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


async def test_soft_delete_restore_permanent_delete_and_trash(make_client):
    client = await make_client()
    await register(client, "trash@example.com", "trash")
    response = await create_note(
        client,
        {
            "body": "Delete and restore /date 2026-12-25 Holiday",
            "tags": ["keep"],
        },
        files=[("files", ("trash.png", PNG, "image/png"))],
    )
    assert response.status_code == 201, response.text
    note = response.json()
    note_id = uuid.UUID(note["id"])
    attachment_id = uuid.UUID(note["attachments"][0]["id"])
    async with SessionLocal() as session:
        row = await session.get(Attachment, attachment_id)
        assert row is not None
        path = Path(get_settings().media_dir) / row.storage_key
    assert path.is_file()

    deleted = await client.delete(f"/api/v1/notes/{note['id']}")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    assert deleted.json()["restore_url"].endswith("/restore")
    assert (await client.get(f"/api/v1/notes/{note['id']}")).status_code == 404
    assert ids((await client.get("/api/v1/notes")).json()["items"]) == set()
    trash = (await client.get("/api/v1/notes/trash")).json()["items"]
    assert ids(trash) == {note["id"]}
    assert trash[0]["deleted_at"]
    assert path.is_file()

    restored = await client.post(f"/api/v1/notes/{note['id']}/restore")
    assert restored.status_code == 200
    assert restored.json()["deleted_at"] is None
    assert (await client.get(f"/api/v1/notes/{note['id']}")).status_code == 200
    assert (await client.get("/api/v1/notes/trash")).json()["items"] == []

    assert (await client.delete(f"/api/v1/notes/{note['id']}")).status_code == 200
    permanent = await client.delete(f"/api/v1/notes/{note['id']}/permanent")
    assert permanent.status_code == 200
    assert (await client.get(f"/api/v1/notes/{note['id']}")).status_code == 404
    assert not path.exists()
    async with SessionLocal() as session:
        assert await session.get(Note, note_id) is None
        assert await session.get(Attachment, attachment_id) is None


async def test_json_export_import_round_trip_preserves_content(make_client):
    client = await make_client()
    await register(client, "roundtrip@example.com", "roundtrip")
    response = await create_note(
        client,
        {
            "body": "Export me /date 2027-01-02 NewYear",
            "title": "Trip",
            "tags": ["trip", "photo"],
        },
        files=[("files", ("trip.png", PNG, "image/png"))],
    )
    assert response.status_code == 201, response.text
    original = response.json()

    exported = await client.get("/api/v1/export", params={"format": "json"})
    assert exported.status_code == 200, exported.text
    document = exported.json()
    assert document["format"] == "journal-export"
    exported_note = next(item for item in document["notes"] if item["id"] == original["id"])
    assert {tag["name"] for tag in exported_note["tags"]} == {"trip", "photo"}
    assert exported_note["date_refs"][0]["target_date"] == "2027-01-02"
    assert exported_note["attachments"][0]["content_included"] is True
    assert exported_note["attachments"][0]["content_base64"]

    imported = await client.post(
        "/api/v1/export/import",
        files={
            "file": (
                "journal-export.json",
                json.dumps(document).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert imported.status_code == 200, imported.text
    result = imported.json()
    assert result["imported"] == 1
    assert result["attachments_created"] == 1
    new_id = result["note_ids"][0]
    assert new_id != original["id"]

    recreated = (await client.get(f"/api/v1/notes/{new_id}")).json()
    assert recreated["title"] == "Trip"
    assert recreated["body"] == "Export me /date 2027-01-02 NewYear"
    assert {tag["name"] for tag in recreated["tags"]} == {"trip", "photo"}
    assert recreated["date_refs"][0]["target_date"] == "2027-01-02"
    assert len(recreated["attachments"]) == 1
    assert recreated["attachments"][0]["mime_type"] == "image/webp"
    assert (await client.get(recreated["attachments"][0]["url"])).status_code == 200
    assert (await client.get(f"/api/v1/notes/{original['id']}")).status_code == 200
    async with SessionLocal() as session:
        assert (
            await session.scalar(
                select(func.count()).select_from(Note).where(Note.deleted_at.is_(None))
            )
            == 2
        )
