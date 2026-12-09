"""Anthropic Messages API: ``POST {root}/v1/messages`` with ``x-api-key`` auth.

``base_url`` may be the bare host (``https://api.anthropic.com``, as the provider profile declares
it) or already end in ``/v1``; ``/v1`` is appended only when missing. Message conversion (system extraction, role shape) reuses ``convert_messages_to_anthropic`` so the
wire body matches what the agent's own Anthropic transport sends.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from agent.anthropic_message_convert import convert_messages_to_anthropic
from agent.transports.types import NormalizedResponse, Usage

from .base import WireAdapter, WireProtocolError, WireRequest, normalize_messages, require_object

ANTHROPIC_VERSION = "2023-06-01"
# The Messages API requires max_tokens; this default applies only when the caller passes none.
_DEFAULT_MAX_TOKENS = 4096
_STOP_REASONS = {
    "end_turn": "stop",
    "stop_sequence": "stop",
    "max_tokens": "length",
    "tool_use": "tool_calls",
    "refusal": "content_filter",
}


class AnthropicMessagesAdapter(WireAdapter):
    protocol = "anthropic_messages"

    def build_request(
        self, messages: Sequence[Mapping[str, str]], *, max_tokens: int | None = None, temperature: float | None = None,
    ) -> WireRequest:
        pairs = normalize_messages(messages)
        system, converted = convert_messages_to_anthropic(
            [{"role": role, "content": content} for role, content in pairs],
            base_url=self.config.base_url,
            model=self.config.model_id,
        )
        body: dict[str, Any] = {
            "model": self.config.model_id,
            "max_tokens": max_tokens if max_tokens is not None else _DEFAULT_MAX_TOKENS,
            "messages": converted,
        }
        if system:
            body["system"] = system
        if temperature is not None:
            body["temperature"] = temperature
        root = self.config.base_url.strip().rstrip("/")
        if not root.endswith("/v1"):
            root += "/v1"
        return WireRequest(url=f"{root}/messages", body=body)

    def request_headers(self, api_key: str) -> dict[str, str]:
        return {"x-api-key": api_key, "anthropic-version": ANTHROPIC_VERSION}

    def parse_response(self, payload: Any) -> NormalizedResponse:
        data = require_object(payload, "messages response")
        blocks = data.get("content")
        if not isinstance(blocks, list):
            raise WireProtocolError("messages response has no content list")
        text = "".join(
            block.get("text", "") for block in blocks
            if isinstance(block, dict) and block.get("type") == "text" and isinstance(block.get("text"), str)
        )
        return NormalizedResponse(
            content=text,
            tool_calls=None,
            finish_reason=_STOP_REASONS.get(str(data.get("stop_reason") or ""), "stop"),
            usage=_usage(data.get("usage")),
        )


def _usage(meta: Any) -> Usage | None:
    if not isinstance(meta, dict):
        return None
    prompt = int(meta.get("input_tokens") or 0)
    completion = int(meta.get("output_tokens") or 0)
    return Usage(
        prompt_tokens=prompt,
        completion_tokens=completion,
        total_tokens=prompt + completion,
        cached_tokens=int(meta.get("cache_read_input_tokens") or 0),
    )
