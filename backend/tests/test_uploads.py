"""Upload validation, media conversion, streaming and attachment lifecycle."""

from __future__ import annotations

import tempfile
import uuid
from pathlib import Path

from app.common.documents import extract_document_text
from app.config import get_settings
from app.db.base import SessionLocal
from app.db.models import Attachment
from tests.helpers import create_note, docx_bytes, png_bytes, register

PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"


async def test_attachments_stream_range_and_reject_active_content(make_client):
    client = await make_client()
    await register(client, "media@example.com", "media")

    response = await create_note(
        client,
        {"body": "Media note"},
        files=[
            ("files", ("pixel.png", png_bytes(), "image/png")),
            ("files", ("doc.pdf", PDF, "application/pdf")),
        ],
    )
    assert response.status_code == 201, response.text
    note = response.json()
    by_kind = {attachment["kind"]: attachment for attachment in note["attachments"]}
    assert set(by_kind) == {"image", "document"}

    audio_range = await client.get(
        f"/api/v1/attachments/{by_kind['image']['id']}", headers={"Range": "bytes=0-3"}
    )
    assert audio_range.status_code == 206
    assert audio_range.headers["content-range"].startswith("bytes 0-3/")
    assert audio_range.headers["x-content-type-options"] == "nosniff"

    thumb = await client.get(
        f"/api/v1/attachments/{by_kind['image']['id']}", params={"variant": "thumb"}
    )
    assert thumb.status_code == 200
    assert thumb.headers["content-type"] == "image/webp"

    svg = await create_note(
        client,
        {"body": "bad"},
        files=[
            ("files", ("x.svg", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "image/svg+xml"))
        ],
    )
    assert svg.status_code == 415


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
        files=[
            ("files", ("evil.txt", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "text/plain"))
        ],
    )
    assert spoofed_text.status_code == 415

    rejected_svg = await create_note(
        client,
        {"body": "svg"},
        files=[
            (
                "files",
                ("evil.svg", b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", "image/svg+xml"),
            )
        ],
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
        files=[("files", (f"file{index}.txt", b"plain text", "text/plain")) for index in range(3)],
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
    await register(client, "webp@example.com", "webpuser")
    response = await create_note(
        client,
        {"body": "Image note"},
        files=[("files", ("photo.png", png_bytes(), "image/png"))],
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
                ("files", ("pixel.png", png_bytes(), "image/png")),
                ("files", ("doc.pdf", PDF, "application/pdf")),
            ],
        )
    ).json()

    listing = (await alice.get("/api/v1/attachments")).json()["items"]
    assert len(listing) == 2
    assert {item["kind"] for item in listing} == {"image", "document"}
    assert all(item["note"]["id"] == note["id"] for item in listing)

    images = (await alice.get("/api/v1/attachments", params={"kind": "image"})).json()["items"]
    assert len(images) == 1
    assert images[0]["kind"] == "image"
    assert images[0]["thumb_url"]

    assert (await bob.get("/api/v1/attachments")).json()["items"] == []


async def test_attachment_and_note_delete_remove_files(make_client):
    client = await make_client()
    await register(client, "files@example.com", "files")
    response = await create_note(
        client, {"body": "with file"}, files=[("files", ("x.png", png_bytes(), "image/png"))]
    )
    assert response.status_code == 201, response.text
    note = response.json()
    attachment = note["attachments"][0]
    media_root = Path(get_settings().media_dir)
    async with SessionLocal() as session:
        row = await session.get(Attachment, uuid.UUID(attachment["id"]))
        original = media_root / row.storage_key
        thumb = media_root / (row.thumb_storage_key or "")
    assert original.is_file() and thumb.is_file()

    assert (await client.delete(f"/api/v1/attachments/{attachment['id']}")).status_code == 200
    assert not original.exists() and not thumb.exists()

    response2 = await create_note(
        client, {"body": "delete note"}, files=[("files", ("y.png", png_bytes(), "image/png"))]
    )
    assert response2.status_code == 201, response2.text
    note2 = response2.json()
    attachment2 = note2["attachments"][0]
    async with SessionLocal() as session:
        row2 = await session.get(Attachment, uuid.UUID(attachment2["id"]))
        path2 = media_root / row2.storage_key
    assert (await client.delete(f"/api/v1/notes/{note2['id']}")).status_code == 200
    assert path2.exists()  # soft delete keeps media for Trash
    assert (await client.delete(f"/api/v1/notes/{note2['id']}/permanent")).status_code == 200
    assert not path2.exists()


async def test_document_text_extraction():
    with tempfile.TemporaryDirectory() as directory:
        text_path = Path(directory) / "note.md"
        text_path.write_text("# Heading\nBody text", encoding="utf-8")
        assert (
            extract_document_text(text_path, "text/markdown", "note.md") == "# Heading\nBody text"
        )
        docx_path = Path(directory) / "note.docx"
        docx_path.write_bytes(docx_bytes("Hello from docx"))
        assert extract_document_text(docx_path, None, "note.docx") == "Hello from docx"
