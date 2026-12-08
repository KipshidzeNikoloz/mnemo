import json
import uuid

from app.ai.prompts import build_enrichment_prompt
from app.common.note_links import extract_note_links, render_note_links
from app.db.base import SessionLocal
from app.db.models import ProcessingJob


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


async def create_note(client, payload: dict):
    response = await client.post(
        "/api/v1/notes", data={"payload": json.dumps(payload)}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_page_pagination_totals(make_client):
    client = await make_client()
    await register(client, "page@example.com", "pager")
    for index in range(12):
        await create_note(client, {"body": f"paged note {index}"})

    first = (
        await client.get("/api/v1/notes", params={"page": 1, "per_page": 10})
    ).json()
    assert len(first["items"]) == 10
    assert first["page"] == 1
    assert first["per_page"] == 10
    assert first["total"] == 12
    assert first["pages"] == 2
    assert first["next_cursor"] is None

    second = (
        await client.get("/api/v1/notes", params={"page": 2, "per_page": 10})
    ).json()
    assert len(second["items"]) == 2
    assert second["page"] == 2
    assert second["pages"] == 2

    bad = await client.get("/api/v1/notes", params={"page": 1, "per_page": 37})
    assert bad.status_code == 422


async def test_multi_tag_and_date_filters(make_client):
    client = await make_client()
    await register(client, "filter@example.com", "filterer")
    first = await create_note(
        client,
        {"body": "both tags", "entry_date": "2026-01-05", "tags": ["alpha", "beta"]},
    )
    second = await create_note(
        client,
        {"body": "one tag", "entry_date": "2026-02-10", "tags": ["alpha"]},
    )

    both = (
        await client.get("/api/v1/notes", params={"tags": "alpha,beta"})
    ).json()["items"]
    assert [item["id"] for item in both] == [first["id"]]

    alpha = (
        await client.get("/api/v1/notes", params={"tags": "alpha"})
    ).json()["items"]
    assert {item["id"] for item in alpha} == {first["id"], second["id"]}

    february = (
        await client.get(
            "/api/v1/notes",
            params={"date_from": "2026-02-01", "date_to": "2026-02-28"},
        )
    ).json()["items"]
    assert [item["id"] for item in february] == [second["id"]]


async def test_manual_note_tags_independent_of_body(make_client):
    alice = await make_client()
    bob = await make_client()
    await register(alice, "tagalice@example.com", "tagalice")
    await register(bob, "tagbob@example.com", "tagbob")

    note = await create_note(alice, {"body": "no hashtags here"})
    created_tag = (await alice.post("/api/v1/tags", json={"name": "manual"})).json()

    added = await alice.post(
        f"/api/v1/notes/{note['id']}/tags", json={"tag_id": created_tag["id"]}
    )
    assert added.status_code == 200, added.text
    assert [tag["name"] for tag in added.json()["tags"]] == ["manual"]

    by_name = await alice.post(
        f"/api/v1/notes/{note['id']}/tags", json={"name": "fresh-tag"}
    )
    assert by_name.status_code == 200
    assert {tag["name"] for tag in by_name.json()["tags"]} == {"manual", "fresh-tag"}

    removed = await alice.delete(
        f"/api/v1/notes/{note['id']}/tags/{created_tag['id']}"
    )
    assert removed.status_code == 200
    assert [tag["name"] for tag in removed.json()["tags"]] == ["fresh-tag"]

    foreign_tag = (await bob.post("/api/v1/tags", json={"name": "foreign"})).json()
    denied = await alice.post(
        f"/api/v1/notes/{note['id']}/tags", json={"tag_id": foreign_tag["id"]}
    )
    assert denied.status_code == 404


async def test_granular_reprocess_jobs(make_client):
    client = await make_client()
    await register(client, "granular@example.com", "granular")
    await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": "http://127.0.0.1:9/v1",
            "text_model": "mock",
            "auto_title": False,
            "auto_summary": False,
            "auto_tags": False,
        },
    )
    note = await create_note(client, {"body": "granular body"})

    response = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["tags"]}
    )
    assert response.status_code == 200, response.text

    async with SessionLocal() as session:
        job = (
            await session.execute(
                ProcessingJob.__table__.select()
                .where(ProcessingJob.note_id == uuid.UUID(note["id"]))
                .order_by(ProcessingJob.created_at.desc())
            )
        ).mappings().first()
        assert job is not None
        assert job["stage"] == "enrich"
        assert job["requested_tasks"] == ["tags"]

    invalid = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["nonsense"]}
    )
    assert invalid.status_code == 422


def test_linked_note_rendering_and_prompt_context():
    linked_id = uuid.uuid4()
    body = f"See [[note:{linked_id}|Telegram Bot Note]] and the earlier note."
    assert extract_note_links(body) == [linked_id]

    rendered = render_note_links(body, {linked_id: {"title": "Telegram Bot Note"}})
    assert "[[note:" not in rendered
    assert "[linked note: Telegram Bot Note]" in rendered

    messages = build_enrichment_prompt(
        rendered,
        None,
        {"title": True, "summary": True, "tags": True},
        ["existing"],
        [
            {
                "title": "Telegram Bot Note",
                "summary": "The bot capture worked.",
                "snippet": "Testing the Telegram bot.",
            }
        ],
    )
    system = messages[0]["content"].lower()
    user = messages[1]["content"]
    assert "linked note context" in system
    assert "do not copy" in system
    assert "Linked note context" in user
    assert "The bot capture worked." in user
    assert "Testing the Telegram bot." in user


async def test_explicit_title_rerun_overwrites_existing_title(make_client, ai_server):
    import asyncio

    from app.db.models import Note
    from app.worker.runner import wake_worker, worker_loop

    client = await make_client()
    await register(client, "retitle@example.com", "retitler")
    await client.put(
        "/api/v1/settings/ai",
        json={
            "text_provider": "openai_compatible",
            "text_base_url": ai_server,
            "text_model": "mock-text",
            "text_json_mode": "auto",
            "auto_title": True,
            "auto_summary": False,
            "auto_tags": False,
            "review_mode": "auto_apply",
        },
    )
    note = await create_note(client, {"body": "a note that needs a better title", "title": "Manual title"})

    response = await client.post(
        f"/api/v1/notes/{note['id']}/reprocess", json={"tasks": ["title"]}
    )
    assert response.status_code == 200, response.text

    task = asyncio.create_task(worker_loop())
    wake_worker()
    try:
        title = None
        for _ in range(80):
            await asyncio.sleep(0.2)
            async with SessionLocal() as session:
                row = await session.get(Note, uuid.UUID(note["id"]))
                if row is not None and row.title == "Mock Title":
                    title = row.title
                    break
        assert title == "Mock Title"
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
