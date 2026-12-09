"""Shared fixtures for the wire adapter tests. Every HTTP call goes through httpx.MockTransport."""

from __future__ import annotations

from typing import Any, Callable

import httpx

SECRET = "sk-wire-TEST-SENTINEL-93f1c0de"
MESSAGES = [
    {"role": "system", "content": "Be brief."},
    {"role": "user", "content": "ping"},
]

Handler = Callable[[httpx.Request], httpx.Response]


def mock_client(handler: Handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


def json_response(status: int, body: Any, headers: dict[str, str] | None = None) -> httpx.Response:
    return httpx.Response(status, json=body, headers=headers)


def recording(handler: Handler | None = None) -> tuple[list[httpx.Request], Handler]:
    """Return (seen requests, handler). The default handler answers 200 with an empty object."""
    seen: list[httpx.Request] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if handler is None:
            return json_response(200, {})
        return handler(request)

    return seen, _handler


OK_PAYLOADS: dict[str, Any] = {
    "openai_compatible": {
        "choices": [{"message": {"role": "assistant", "content": "pong"}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": 3, "completion_tokens": 1, "total_tokens": 4},
    },
    "google_gemini": {
        "candidates": [{"content": {"role": "model", "parts": [{"text": "pong"}]}, "finishReason": "STOP"}],
        "usageMetadata": {"promptTokenCount": 3, "candidatesTokenCount": 1, "totalTokenCount": 4},
    },
    "anthropic_messages": {
        "content": [{"type": "text", "text": "pong"}],
        "stop_reason": "end_turn",
        "usage": {"input_tokens": 3, "output_tokens": 1},
    },
}
