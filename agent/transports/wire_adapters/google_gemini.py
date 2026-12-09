"""Google Gemini native REST: ``POST {base_url}/models/{model}:generateContent``.

``base_url`` is the API root including its version segment (``.../v1beta``). The key travels in the
``x-goog-api-key`` header, never in the query string, so it cannot reach a URL that gets logged.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence
from urllib.parse import quote

from agent.transports.types import NormalizedResponse, Usage

from .base import WireAdapter, WireProtocolError, WireRequest, normalize_messages, require_object

_FINISH_REASONS = {
    "STOP": "stop",
    "MAX_TOKENS": "length",
    "SAFETY": "content_filter",
    "RECITATION": "content_filter",
    "BLOCKLIST": "content_filter",
    "PROHIBITED_CONTENT": "content_filter",
    "SPII": "content_filter",
}


class GoogleGeminiAdapter(WireAdapter):
    protocol = "google_gemini"

    def _model_path(self) -> str:
        model = self.config.model_id.strip()
        if model.startswith("models/"):
            model = model[len("models/"):]
        # Encoded as one path segment: a '?' or '/' in a model id must not change the URL's shape.
        return f"models/{quote(model, safe='')}"

    def build_request(
        self, messages: Sequence[Mapping[str, str]], *, max_tokens: int | None = None, temperature: float | None = None,
    ) -> WireRequest:
        pairs = normalize_messages(messages)
        system_text = [content for role, content in pairs if role == "system"]
        contents = [
            {"role": "model" if role == "assistant" else "user", "parts": [{"text": content}]}
            for role, content in pairs if role != "system"
        ]
        body: dict[str, Any] = {"contents": contents}
        if system_text:
            body["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_text)}]}
        generation: dict[str, Any] = {}
        if max_tokens is not None:
            generation["maxOutputTokens"] = max_tokens
        if temperature is not None:
            generation["temperature"] = temperature
        if generation:
            body["generationConfig"] = generation
        url = f"{self.config.base_url.strip().rstrip('/')}/{self._model_path()}:generateContent"
        return WireRequest(url=url, body=body)

    def request_headers(self, api_key: str) -> dict[str, str]:
        return {"x-goog-api-key": api_key}

    def parse_response(self, payload: Any) -> NormalizedResponse:
        data = require_object(payload, "generateContent response")
        candidates = data.get("candidates")
        if not isinstance(candidates, list) or not candidates or not isinstance(candidates[0], dict):
            feedback = data.get("promptFeedback")
            reason = feedback.get("blockReason", "unknown") if isinstance(feedback, dict) else "unknown"
            raise WireProtocolError(f"generateContent response has no candidates (blockReason={reason})")
        candidate = candidates[0]
        content = candidate.get("content") if isinstance(candidate.get("content"), dict) else {}
        parts = content.get("parts") if isinstance(content.get("parts"), list) else []
        text = "".join(
            part.get("text", "") for part in parts
            if isinstance(part, dict) and not part.get("thought") and isinstance(part.get("text"), str)
        )
        return NormalizedResponse(
            content=text,
            tool_calls=None,
            finish_reason=_FINISH_REASONS.get(str(candidate.get("finishReason") or ""), "stop"),
            usage=_usage(data.get("usageMetadata")),
        )


def _usage(meta: Any) -> Usage | None:
    if not isinstance(meta, dict):
        return None
    return Usage(
        prompt_tokens=int(meta.get("promptTokenCount") or 0),
        completion_tokens=int(meta.get("candidatesTokenCount") or 0),
        total_tokens=int(meta.get("totalTokenCount") or 0),
    )
