"""JSON export/import round trips and atomic import validation."""

from __future__ import annotations

import json

from sqlalchemy import func, select

from app.db.base import SessionLocal
from app.db.models import Attachment, Comment, Note
from tests.helpers import create_note, png_bytes, register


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
        files=[("files", ("trip.png", png_bytes(), "image/png"))],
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


async def test_import_rejects_later_invalid_note_without_partial_rows(make_client):
    client = await make_client()
    await register(client, "atomic-import@example.com", "atomicimport")
    document = {
        "notes": [
            {
                "title": "Valid note",
                "body": "This note would be imported",
                "tags": ["kept"],
                "comments": ["A comment that must not survive"],
            },
            {
                "title": "Invalid note",
                "body": "Bad entry date",
                "entry_date": "not-a-date",
            },
        ]
    }
    response = await client.post(
        "/api/v1/export/import",
        files={
            "file": (
                "journal.json",
                json.dumps(document).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert response.status_code == 422, response.text
    async with SessionLocal() as session:
        for model in (Note, Comment, Attachment):
            assert await session.scalar(select(func.count()).select_from(model)) == 0
