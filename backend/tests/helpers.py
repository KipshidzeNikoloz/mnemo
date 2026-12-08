"""Shared factories and byte fixtures for the API test suite."""

from __future__ import annotations

import io
import json
import wave
import zipfile

import httpx
from PIL import Image


def png_bytes() -> bytes:
    """A small, valid PNG that the upload pipeline converts to WebP."""
    buffer = io.BytesIO()
    Image.new("RGB", (120, 90), (20, 120, 160)).save(buffer, format="PNG")
    return buffer.getvalue()


def wav_bytes(seconds: float = 0.2) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(16000)
        handle.writeframes(b"\x00\x00" * int(16000 * seconds))
    return buffer.getvalue()


def docx_bytes(text: str) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            "word/document.xml",
            (
                '<w:document xmlns:w="http://schemas.openxmlformats.org/'
                'wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'
                f"{text}"
                "</w:t></w:r></w:p></w:body></w:document>"
            ),
        )
    return buffer.getvalue()


async def register_response(
    client: httpx.AsyncClient,
    email: str,
    username: str,
    invite_token: str | None = None,
) -> httpx.Response:
    """Raw registration request, for tests that exercise rejected registrations."""
    payload = {
        "email": email,
        "username": username,
        "password": "password123",
        "display_name": username.title(),
    }
    if invite_token is not None:
        payload["invite_token"] = invite_token
    return await client.post("/api/v1/auth/register", json=payload)


async def register(
    client: httpx.AsyncClient,
    email: str,
    username: str,
    invite_token: str | None = None,
) -> dict:
    response = await register_response(client, email, username, invite_token)
    assert response.status_code == 201, response.text
    return response.json()


async def create_note(
    client: httpx.AsyncClient, payload: dict, files: list | None = None
) -> httpx.Response:
    return await client.post(
        "/api/v1/notes", data={"payload": json.dumps(payload)}, files=files or []
    )


async def configure_server_ai(client: httpx.AsyncClient, **payload) -> httpx.Response:
    """Configure the admin-owned provider endpoints."""
    return await client.put("/api/v1/admin/ai", json=payload)


async def configure_ai_preferences(client: httpx.AsyncClient, **payload) -> httpx.Response:
    """Configure per-user automation, review and prompt preferences."""
    return await client.put("/api/v1/settings/ai", json=payload)
