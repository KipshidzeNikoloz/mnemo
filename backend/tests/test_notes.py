"""Note creation, search, filters, pagination, pinning and trash lifecycle."""

from __future__ import annotations

import uuid
from pathlib import Path

from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import Attachment, Note
from tests.helpers import create_note, png_bytes, register


def ids(items: list[dict]) -> set[str]:
    return {item["id"] for item in items}


async def test_search_pagination_and_cursors(make_client):
    client = await make_client()
    await register(client, "ext@example.com", "ext")

    bodies = ["alpha unique word", "beta other", "gamma third"]
    created = []
    for body in bodies:
        response = await create_note(client, {"body": body})
        assert response.status_code == 201, response.text
        created.append(response.json())

    search = (await client.get("/api/v1/notes", params={"q": "alpha"})).json()
    assert len(search["items"]) == 1
    assert search["items"][0]["body"] == "alpha unique word"

    page1 = (await client.get("/api/v1/notes", params={"limit": 2})).json()
    assert len(page1["items"]) == 2 and page1["next_cursor"]
    page2 = (
        await client.get("/api/v1/notes", params={"limit": 2, "cursor": page1["next_cursor"]})
    ).json()
    assert len(page2["items"]) == 1
    assert {item["id"] for item in page1["items"]} | {item["id"] for item in page2["items"]} == {
        note["id"] for note in created
    }


async def test_page_pagination_totals(make_client):
    client = await make_client()
    await register(client, "page@example.com", "pager")
    for index in range(12):
        response = await create_note(client, {"body": f"paged note {index}"})
        assert response.status_code == 201, response.text

    first = (await client.get("/api/v1/notes", params={"page": 1, "per_page": 10})).json()
    assert len(first["items"]) == 10
    assert first["page"] == 1
    assert first["per_page"] == 10
    assert first["total"] == 12
    assert first["pages"] == 2
    assert first["next_cursor"] is None

    second = (await client.get("/api/v1/notes", params={"page": 2, "per_page": 10})).json()
    assert len(second["items"]) == 2
    assert second["page"] == 2
    assert second["pages"] == 2

    bad = await client.get("/api/v1/notes", params={"page": 1, "per_page": 37})
    assert bad.status_code == 422


async def test_note_patch_resyncs_date_refs(make_client):
    client = await make_client()
    await register(client, "patch@example.com", "patch")
    response = await create_note(client, {"body": "/date tomorrow First"})
    assert response.status_code == 201, response.text
    note = response.json()
    assert note["date_refs"][0]["label"] == "First"

    patched = await client.patch(
        f"/api/v1/notes/{note['id']}",
        json={"body": "/date 2026-12-25 Christmas", "entry_date": "2026-12-24"},
    )
    assert patched.status_code == 200, patched.text
    updated = patched.json()
    assert updated["entry_date"] == "2026-12-24"
    assert len(updated["date_refs"]) == 1
    assert updated["date_refs"][0]["target_date"] == "2026-12-25"
    assert updated["date_refs"][0]["label"] == "Christmas"


async def test_fts_tag_date_pinned_and_location_filters(make_client):
    client = await make_client()
    await register(client, "filters@example.com", "filters")

    created_notes = []
    for body, extra in (
        ("rocket launch alpha", {"entry_date": "2026-03-15", "tags": ["work", "urgent"]}),
        (
            "garden beta",
            {
                "entry_date": "2026-04-01",
                "tags": ["work"],
                "location_name": "Tbilisi",
                "latitude": 41.7151,
                "longitude": 44.8271,
            },
        ),
        ("rocket gamma", {"entry_date": "2026-04-02", "tags": ["urgent"]}),
        ("delta unrelated", {"entry_date": "2025-12-31"}),
    ):
        response = await create_note(client, {"body": body, **extra})
        assert response.status_code == 201, response.text
        created_notes.append(response.json())
    first, second, third, fourth = created_notes

    for note in (first, third):
        pinned = await client.patch(f"/api/v1/notes/{note['id']}", json={"pinned": True})
        assert pinned.status_code == 200, pinned.text

    rocket = (await client.get("/api/v1/notes", params={"q": "rocket"})).json()["items"]
    assert ids(rocket) == {first["id"], third["id"]}
    phrase = (await client.get("/api/v1/notes", params={"q": "rocket launch"})).json()["items"]
    assert ids(phrase) == {first["id"]}
    assert ids((await client.get("/api/v1/notes", params={"q": "garden"})).json()["items"]) == {
        second["id"]
    }

    both_tags = (await client.get("/api/v1/notes", params={"tags": "work,urgent"})).json()["items"]
    assert ids(both_tags) == {first["id"]}
    single_tag = (await client.get("/api/v1/notes", params={"tag": "work"})).json()["items"]
    assert ids(single_tag) == {first["id"], second["id"]}

    exact_date = (await client.get("/api/v1/notes", params={"date": "2026-04-01"})).json()["items"]
    assert ids(exact_date) == {second["id"]}
    date_range = (
        await client.get(
            "/api/v1/notes",
            params={"date_from": "2026-04-01", "date_to": "2026-04-02"},
        )
    ).json()["items"]
    assert ids(date_range) == {second["id"], third["id"]}

    pinned_true = (await client.get("/api/v1/notes", params={"pinned": "true"})).json()["items"]
    assert ids(pinned_true) == {first["id"], third["id"]}
    pinned_false = (await client.get("/api/v1/notes", params={"pinned": "false"})).json()["items"]
    assert ids(pinned_false) == {second["id"], fourth["id"]}

    located = (await client.get("/api/v1/notes", params={"has_location": "true"})).json()["items"]
    assert ids(located) == {second["id"]}
    unlocated = (await client.get("/api/v1/notes", params={"has_location": "false"})).json()[
        "items"
    ]
    assert ids(unlocated) == {first["id"], third["id"], fourth["id"]}

    combined = (await client.get("/api/v1/notes", params={"q": "rocket", "tags": "urgent"})).json()[
        "items"
    ]
    assert ids(combined) == {first["id"], third["id"]}


async def test_multi_tag_and_date_filters(make_client):
    client = await make_client()
    await register(client, "filter@example.com", "filterer")
    first_response = await create_note(
        client,
        {"body": "both tags", "entry_date": "2026-01-05", "tags": ["alpha", "beta"]},
    )
    assert first_response.status_code == 201, first_response.text
    second_response = await create_note(
        client,
        {"body": "one tag", "entry_date": "2026-02-10", "tags": ["alpha"]},
    )
    assert second_response.status_code == 201, second_response.text
    first, second = first_response.json(), second_response.json()

    both = (await client.get("/api/v1/notes", params={"tags": "alpha,beta"})).json()["items"]
    assert [item["id"] for item in both] == [first["id"]]

    alpha = (await client.get("/api/v1/notes", params={"tags": "alpha"})).json()["items"]
    assert {item["id"] for item in alpha} == {first["id"], second["id"]}

    february = (
        await client.get(
            "/api/v1/notes",
            params={"date_from": "2026-02-01", "date_to": "2026-02-28"},
        )
    ).json()["items"]
    assert [item["id"] for item in february] == [second["id"]]


async def test_pin_cap_is_three_and_feed_separates_pinned(make_client):
    client = await make_client()
    await register(client, "pins@example.com", "pinner")

    notes = []
    for index in range(4):
        response = await create_note(client, {"body": f"pin candidate {index}"})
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
    replacement = await client.patch(f"/api/v1/notes/{notes[3]['id']}", json={"pinned": True})
    assert replacement.status_code == 200
    feed = (await client.get("/api/v1/notes")).json()
    assert len(feed["pinned"]) == 3


async def test_soft_delete_restore_permanent_delete_and_trash(make_client):
    client = await make_client()
    await register(client, "trash@example.com", "trash")
    response = await create_note(
        client,
        {
            "body": "Delete and restore /date 2026-12-25 Holiday",
            "tags": ["keep"],
        },
        files=[("files", ("trash.png", png_bytes(), "image/png"))],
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
