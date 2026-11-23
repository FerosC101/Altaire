"""Fake OpenAI-compatible endpoint for CS 413 Lab 3.

Standard library only. Used so that no real LLM provider or key is ever
contacted during verification testing. The only "key" sent to this server is
the dummy string lab3-dummy-key-not-a-secret; it is never printed or logged.

Modes (set with POST /__mode {"mode": "..."}):
  ok       - returns a structured adversarial-review JSON for Skeptic prompts,
             {} for any other agent.
  garbage  - returns non-JSON text.
  slow     - sleeps 10s, then behaves like "ok".
  error500 - responds with HTTP 500.
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

_STATE = {"mode": "ok"}

_ADVERSARIAL_MARKER = "You are an adversarial reviewer"

_OK_ADVERSARIAL_CONTENT = {
    "additional_challenges": [
        {
            "challenge": "LAB3-MOCK: Is the validation split representative of deployment data?",
            "risk": "LAB3-MOCK risk text",
            "severity": "critical",
            "evidence": "A" * 1000,
            "recommendation": "LAB3-MOCK recommendation",
        }
    ],
    "verdict_comment": "LAB3-MOCK verdict comment",
}


def _log(mode: str, is_adversarial: bool) -> None:
    # Never print headers: the dummy API key travels in the Authorization header.
    ts = datetime.now(timezone.utc).isoformat()
    print(f"{ts} mode={mode} adversarial_prompt={is_adversarial}", flush=True)


def _extract_messages_text(body: dict) -> str:
    parts = []
    for message in body.get("messages", []) or []:
        content = message.get("content")
        if isinstance(content, str):
            parts.append(content)
    return "\n".join(parts)


class Handler(BaseHTTPRequestHandler):
    server_version = "LAB3MockLLM/1.0"

    def _send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(length) if length else b"{}"
        try:
            return json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            return {}

    def do_GET(self) -> None:
        if self.path == "/__mode":
            self._send_json(200, {"mode": _STATE["mode"]})
            return
        self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path == "/__mode":
            body = self._read_json()
            mode = body.get("mode")
            if mode not in ("ok", "garbage", "slow", "error500"):
                self._send_json(400, {"error": "unknown mode", "mode": mode})
                return
            _STATE["mode"] = mode
            self._send_json(200, {"mode": _STATE["mode"]})
            return

        if self.path == "/v1/chat/completions":
            body = self._read_json()
            text = _extract_messages_text(body)
            is_adversarial = _ADVERSARIAL_MARKER in text
            mode = _STATE["mode"]
            _log(mode, is_adversarial)

            if mode == "error500":
                self._send_json(500, {"error": "LAB3-MOCK forced 500"})
                return

            if mode == "slow":
                time.sleep(10)
                mode = "ok"

            if mode == "garbage":
                content = "this is not json"
            elif is_adversarial:
                content = json.dumps(_OK_ADVERSARIAL_CONTENT)
            else:
                content = json.dumps({})

            self._send_json(200, {
                "choices": [{"message": {"content": content}, "finish_reason": "stop"}],
                "usage": {},
            })
            return

        self._send_json(404, {"error": "not found"})

    def log_message(self, format: str, *args) -> None:  # noqa: A002 - stdlib signature
        pass  # suppress default access logging; _log() above is our audit trail


def main() -> None:
    port = 8080
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"LAB3 mock LLM listening on :{port}, mode={_STATE['mode']}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
