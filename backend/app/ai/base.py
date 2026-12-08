"""Pure-httpx provider implementations used by the AI worker and settings UI."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

from app.ai.json_utils import extract_json
from app.ai.ssrf import validate_url
from app.config import get_settings


def normalize_base_url(value: str | None) -> str:
    """Trim whitespace/slashes and require a safe http(s) URL."""
    url = (value or "").strip()
    if not url:
        raise ValueError("Base URL is required")
    if not (url.startswith("http://") or url.startswith("https://")):
        raise ValueError("Base URL must start with http:// or https://")
    validate_url(url)
    return url.rstrip("/")


def strip_endpoint(url: str, suffix: str) -> str:
    suffix = suffix.rstrip("/")
    if url.endswith(suffix):
        url = url[: -len(suffix)]
    return url.rstrip("/")


def validate_optional_base_url(value: str | None) -> str:
    """Validate a stored/updated base URL, allowing the empty string."""
    url = (value or "").strip()
    if not url:
        return ""
    if not (url.startswith("http://") or url.startswith("https://")):
        raise ValueError("Base URL must start with http:// or https://")
    validate_url(url)
    return url.rstrip("/")


def _clean_headers(headers: Any) -> dict[str, str]:
    if not headers:
        return {}
    if not isinstance(headers, dict):
        raise ValueError("Custom headers must be an object of string values")
    cleaned: dict[str, str] = {}
    for key, value in headers.items():
        if not isinstance(key, str) or not isinstance(value, str):
            raise ValueError("Custom headers must be an object of string values")
        cleaned[key] = value
    return cleaned


class BaseHTTPProvider:
    """Common HTTP plumbing: URL normalisation, headers and model discovery."""

    endpoint_suffix = ""

    def __init__(
        self,
        base_url: str,
        *,
        api_key: str | None = None,
        model: str | None = None,
        custom_headers: dict[str, str] | None = None,
        timeout: float | None = None,
    ) -> None:
        normalized = normalize_base_url(base_url)
        if self.endpoint_suffix:
            normalized = strip_endpoint(normalized, self.endpoint_suffix)
        self.base_url = normalized
        self.api_key = (api_key or "").strip()
        self.model = (model or "").strip()
        self.custom_headers = _clean_headers(custom_headers)
        self.timeout = timeout if timeout is not None else get_settings().ai_http_timeout

    # -- headers -----------------------------------------------------------
    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        headers.update(self.custom_headers)
        return headers

    def _multipart_headers(self) -> dict[str, str]:
        headers = {"Accept": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        headers.update(self.custom_headers)
        return headers

    # -- discovery ---------------------------------------------------------
    async def list_models(self) -> list[str]:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            response = await client.get(f"{self.base_url}/models", headers=self._headers())
            response.raise_for_status()
            payload = response.json()
        entries = payload.get("data") if isinstance(payload, dict) else payload
        if not isinstance(entries, list):
            return []
        models: list[str] = []
        for entry in entries:
            if isinstance(entry, dict):
                identifier = entry.get("id") or entry.get("name")
            else:
                identifier = entry
            if isinstance(identifier, str) and identifier.strip():
                models.append(identifier.strip())
        return models

    async def test(self) -> dict[str, Any]:
        started = time.perf_counter()
        try:
            models = await self.list_models()
        except httpx.HTTPStatusError as exc:
            latency = int((time.perf_counter() - started) * 1000)
            status_code = exc.response.status_code if exc.response is not None else 0
            return {
                "ok": False,
                "status": status_code,
                "latency_ms": latency,
                # Never echo the upstream response body: it enables an SSRF oracle.
                "detail": f"HTTP {status_code}: upstream provider error",
                "models": [],
            }
        except Exception as exc:  # noqa: BLE001 - surfaced to the settings UI
            latency = int((time.perf_counter() - started) * 1000)
            return {
                "ok": False,
                "status": 0,
                "latency_ms": latency,
                "detail": str(exc) or exc.__class__.__name__,
                "models": [],
            }
        latency = int((time.perf_counter() - started) * 1000)
        return {
            "ok": True,
            "status": 200,
            "latency_ms": latency,
            "detail": "Connection successful",
            "models": models,
        }


class BaseTextProvider(BaseHTTPProvider):
    json_mode = "auto"

    async def enrich(self, messages: list[dict[str, str]], json_mode: str | None = None) -> dict:
        raise NotImplementedError


class OpenAICompatibleText(BaseTextProvider):
    endpoint_suffix = "/chat/completions"

    def __init__(
        self,
        base_url: str,
        *,
        api_key: str | None = None,
        model: str | None = None,
        json_mode: str = "auto",
        custom_headers: dict[str, str] | None = None,
        timeout: float | None = None,
    ) -> None:
        super().__init__(
            base_url,
            api_key=api_key,
            model=model,
            custom_headers=custom_headers,
            timeout=timeout,
        )
        self.json_mode = (json_mode or "auto").strip().lower()

    async def _complete(self, messages: list[dict[str, str]], use_json: bool) -> dict:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.2,
        }
        if use_json:
            payload["response_format"] = {"type": "json_object"}
        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=False) as client:
            response = await client.post(
                f"{self.base_url}/chat/completions",
                headers=self._headers(),
                json=payload,
            )
            response.raise_for_status()
            data = response.json()
        try:
            content = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise ValueError("Provider returned an unexpected completion shape") from exc
        if not isinstance(content, str) or not content.strip():
            raise ValueError("Provider returned an empty completion")
        return extract_json(content)

    async def enrich(self, messages: list[dict[str, str]], json_mode: str | None = None) -> dict:
        mode = (json_mode or self.json_mode or "auto").strip().lower()
        use_json = mode in {"json_object", "auto"}
        try:
            return await self._complete(messages, use_json)
        except httpx.HTTPStatusError as exc:
            if (
                mode == "auto"
                and use_json
                and exc.response is not None
                and exc.response.status_code in (400, 422)
            ):
                return await self._complete(messages, False)
            raise


class AnthropicText(BaseTextProvider):
    default_base_url = "https://api.anthropic.com/v1"
    endpoint_suffix = "/messages"

    def __init__(
        self,
        base_url: str | None = None,
        *,
        api_key: str | None = None,
        model: str | None = None,
        custom_headers: dict[str, str] | None = None,
        timeout: float | None = None,
    ) -> None:
        raw = normalize_base_url(base_url or self.default_base_url)
        raw = strip_endpoint(raw, self.endpoint_suffix)
        parsed = urlparse(raw)
        if not parsed.path or parsed.path == "/":
            raw = f"{raw}/v1"
        super().__init__(
            raw,
            api_key=api_key,
            model=model,
            custom_headers=custom_headers,
            timeout=timeout,
        )

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if self.api_key:
            headers["x-api-key"] = self.api_key
        headers["anthropic-version"] = "2023-06-01"
        headers.update(self.custom_headers)
        return headers

    async def enrich(self, messages: list[dict[str, str]], json_mode: str | None = None) -> dict:
        system_parts: list[str] = []
        conversation: list[dict[str, str]] = []
        for message in messages:
            role = message.get("role")
            content = message.get("content") or ""
            if role == "system":
                system_parts.append(str(content))
            elif role in {"user", "assistant"}:
                conversation.append({"role": role, "content": str(content)})
        if not conversation:
            conversation = [
                {"role": "user", "content": "\n".join(system_parts) or "Enrich this note."}
            ]
        payload: dict[str, Any] = {
            "model": self.model,
            "max_tokens": 1024,
            "temperature": 0.2,
            "messages": conversation,
        }
        if system_parts:
            payload["system"] = "\n\n".join(system_parts)
        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=False) as client:
            response = await client.post(
                f"{self.base_url}/messages",
                headers=self._headers(),
                json=payload,
            )
            response.raise_for_status()
            data = response.json()
        blocks = data.get("content") if isinstance(data, dict) else None
        if not isinstance(blocks, list):
            raise ValueError("Provider returned an unexpected message shape")
        text = "".join(
            block.get("text", "")
            for block in blocks
            if isinstance(block, dict) and block.get("type") == "text"
        )
        if not text.strip():
            raise ValueError("Provider returned an empty completion")
        return extract_json(text)


class BaseAudioProvider(BaseHTTPProvider):
    endpoint_suffix = ""

    async def transcribe(
        self,
        file_path: str | Path,
        *,
        filename: str | None = None,
        language: str | None = None,
    ) -> str:
        raise NotImplementedError

    async def _post_audio(
        self,
        path: str | Path,
        *,
        filename: str | None = None,
        language: str | None = None,
        include_model: bool = True,
    ) -> str:
        source = Path(path)
        content = source.read_bytes()
        data: dict[str, str] = {"response_format": "json"}
        if include_model and self.model:
            data["model"] = self.model
        if language:
            data["language"] = language.strip()
        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=False) as client:
            response = await client.post(
                f"{self.base_url}{self.endpoint_suffix}",
                headers=self._multipart_headers(),
                files={
                    "file": (
                        filename or source.name,
                        content,
                        "application/octet-stream",
                    )
                },
                data=data,
            )
            response.raise_for_status()
            payload = response.json()
        text = payload.get("text") if isinstance(payload, dict) else None
        if not isinstance(text, str) or not text.strip():
            raise ValueError("Transcription provider returned no text")
        return text.strip()


class OpenAICompatibleAudio(BaseAudioProvider):
    endpoint_suffix = "/audio/transcriptions"

    async def transcribe(
        self,
        file_path: str | Path,
        *,
        filename: str | None = None,
        language: str | None = None,
    ) -> str:
        return await self._post_audio(
            file_path, filename=filename, language=language, include_model=True
        )


class WhisperCppNativeAudio(BaseAudioProvider):
    endpoint_suffix = "/inference"

    async def transcribe(
        self,
        file_path: str | Path,
        *,
        filename: str | None = None,
        language: str | None = None,
    ) -> str:
        return await self._post_audio(
            file_path, filename=filename, language=language, include_model=False
        )
