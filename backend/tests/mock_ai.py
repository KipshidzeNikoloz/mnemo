"""Deterministic local OpenAI-compatible / whisper.cpp mock server for adapter and worker tests."""
from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class MockState:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.requests: list[dict] = []
        self.reject_json = False
        self.transcript = "Mock voice transcript."
        self.chat_result = {
            "title": "Mock Title",
            "summary": "Mock summary",
            "tags": ["mocktag", "second"],
        }


state = MockState()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args) -> None:  # silence test output
        pass

    def _send(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        state.requests.append(
            {"method": "GET", "path": self.path, "headers": dict(self.headers)}
        )
        if self.path.rstrip("/").endswith("/models"):
            self._send(200, {"data": [{"id": "mock-text"}, {"id": "mock-whisper"}]})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        content_type = self.headers.get("Content-Type", "")
        entry: dict = {
            "method": "POST",
            "path": self.path,
            "headers": dict(self.headers),
            "raw": raw,
        }
        if "application/json" in content_type:
            entry["json"] = json.loads(raw or b"{}")
        state.requests.append(entry)

        path = self.path.rstrip("/")
        if path.endswith("/chat/completions"):
            payload = entry.get("json", {})
            if state.reject_json and "response_format" in payload:
                self._send(400, {"error": {"message": "response_format unsupported"}})
                return
            content = "```json\n" + json.dumps(state.chat_result) + "\n```"
            self._send(200, {"choices": [{"message": {"content": content}}]})
        elif path.endswith("/messages"):
            self._send(
                200, {"content": [{"type": "text", "text": json.dumps(state.chat_result)}]}
            )
        elif path.endswith("/audio/transcriptions") or path.endswith("/inference"):
            self._send(200, {"text": state.transcript})
        else:
            self._send(404, {"error": "not found"})


def start() -> ThreadingHTTPServer:
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
