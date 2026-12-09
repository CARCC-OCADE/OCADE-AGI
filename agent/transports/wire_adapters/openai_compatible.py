"""OpenAI-compatible chat completions: ``POST {base_url}/chat/completions`` with Bearer auth.

``base_url`` is the API root including its version segment (``https://api.openai.com/v1``).
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from agent.transports.types import NormalizedResponse, Usage

from .base import WireAdapter, WireProtocolError, WireRequest, normalize_messages, require_object


class OpenAICompatibleAdapter(WireAdapter):
    protocol = "openai_compatible"

    def build_request(
        self, messages: Sequence[Mapping[str, str]], *, max_tokens: int | None = None, temperature: float | None = None,
    ) -> WireRequest:
        body: dict[str, Any] = {
            "model": self.config.model_id,
            "messages": [{"role": role, "content": content} for role, content in normalize_messages(messages)],
        }
        if max_tokens is not None:
            body["max_tokens"] = max_tokens
        if temperature is not None:
            body["temperature"] = temperature
        return WireRequest(url=f"{self.config.base_url.strip().rstrip('/')}/chat/completions", body=body)

    def request_headers(self, api_key: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {api_key}"}

    def parse_response(self, payload: Any) -> NormalizedResponse:
        data = require_object(payload, "chat completion response")
        choices = data.get("choices")
        if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
            raise WireProtocolError("chat completion response has no choices")
        choice = choices[0]
        message = choice.get("message") if isinstance(choice.get("message"), dict) else {}
        usage = data.get("usage")
        usage_obj = None
        if isinstance(usage, dict):
            usage_obj = Usage(
                prompt_tokens=int(usage.get("prompt_tokens") or 0),
                completion_tokens=int(usage.get("completion_tokens") or 0),
                total_tokens=int(usage.get("total_tokens") or 0),
            )
        return NormalizedResponse(
            content=message.get("content") or "",
            tool_calls=None,
            finish_reason=str(choice.get("finish_reason") or "stop"),
            usage=usage_obj,
        )
