import json
import wave
from pathlib import Path

from app.ai.base import (
    AnthropicText,
    OpenAICompatibleAudio,
    OpenAICompatibleText,
    WhisperCppNativeAudio,
)
from app.ai.json_utils import extract_json
from tests.mock_ai import state

MESSAGES = [
    {"role": "system", "content": "Return strict JSON."},
    {"role": "user", "content": "Write about today."},
]


def _wav(tmp_path: Path) -> Path:
    path = tmp_path / "voice.wav"
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(16000)
        handle.writeframes(b"\x00\x00" * 3200)
    return path


def _header(entry: dict, name: str) -> str | None:
    for key, value in entry["headers"].items():
        if key.lower() == name.lower():
            return value
    return None


def test_extract_json_strips_fences_and_chatter():
    raw = 'Sure!\n```json\n{"title": "T", "tags": ["#a", "a", "b"]}\n```\nDone.'
    result = extract_json(raw)
    assert result["title"] == "T"
    assert result["tags"] == ["a", "b"]


async def test_openai_text_auto_falls_back_once(ai_server):
    state.reject_json = True
    provider = OpenAICompatibleText(ai_server, model="mock-text")
    result = await provider.enrich(MESSAGES, "auto")
    assert result["title"] == "Mock Title"

    chats = [r for r in state.requests if r["path"].endswith("/chat/completions")]
    assert len(chats) == 2
    assert "response_format" in chats[0]["json"]
    assert "response_format" not in chats[1]["json"]
    assert _header(chats[0], "authorization") is None


async def test_openai_text_prompt_only_and_json_object(ai_server):
    provider = OpenAICompatibleText(ai_server, model="mock-text")
    await provider.enrich(MESSAGES, "prompt_only")
    await provider.enrich(MESSAGES, "json_object")

    chats = [r for r in state.requests if r["path"].endswith("/chat/completions")]
    assert len(chats) == 2
    assert "response_format" not in chats[0]["json"]
    assert chats[1]["json"]["response_format"] == {"type": "json_object"}


async def test_openai_text_key_and_custom_headers(ai_server):
    provider = OpenAICompatibleText(
        ai_server,
        api_key="secret-key",
        model="mock-text",
        custom_headers={"X-Gateway": "journal"},
    )
    await provider.enrich(MESSAGES, "prompt_only")
    chat = next(r for r in state.requests if r["path"].endswith("/chat/completions"))
    assert _header(chat, "authorization") == "Bearer secret-key"
    assert _header(chat, "x-gateway") == "journal"


async def test_model_discovery_and_test(ai_server):
    provider = OpenAICompatibleText(ai_server, model="mock-text")
    models = await provider.list_models()
    assert models == ["mock-text", "mock-whisper"]
    result = await provider.test()
    assert result["ok"] is True
    assert result["status"] == 200
    assert "mock-text" in result["models"]


async def test_openai_audio_multipart(ai_server, tmp_path):
    provider = OpenAICompatibleAudio(ai_server, model="mock-whisper", api_key="")
    text = await provider.transcribe(_wav(tmp_path), language="en")
    assert text == "Mock voice transcript."
    entry = next(r for r in state.requests if r["path"].endswith("/audio/transcriptions"))
    assert b'name="model"' in entry["raw"]
    assert b"mock-whisper" in entry["raw"]
    assert _header(entry, "authorization") is None


async def test_whisper_cpp_native_endpoint(ai_server, tmp_path):
    provider = WhisperCppNativeAudio(f"{ai_server}/inference")
    text = await provider.transcribe(_wav(tmp_path))
    assert text == "Mock voice transcript."
    entry = next(r for r in state.requests if r["path"].endswith("/inference"))
    assert entry["path"] == "/v1/inference"
    assert b'name="model"' not in entry["raw"]


async def test_anthropic_adapter(ai_server):
    provider = AnthropicText(ai_server, api_key="anthropic-key", model="claude-test")
    result = await provider.enrich(MESSAGES)
    assert result["title"] == "Mock Title"
    entry = next(r for r in state.requests if r["path"].endswith("/messages"))
    assert _header(entry, "x-api-key") == "anthropic-key"
    assert _header(entry, "anthropic-version")
    assert entry["json"]["model"] == "claude-test"
    assert json.loads(entry["raw"])["max_tokens"] > 0
