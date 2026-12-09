"""Anthropic Messages adapter: request shape, x-api-key auth, response parsing."""

from __future__ import annotations

import json

import pytest

from agent.transports.wire_adapters import (
    ANTHROPIC_VERSION,
    AnthropicMessagesAdapter,
    WireConfig,
    WireProtocolError,
    WireRequestError,
)

from .helpers import MESSAGES, OK_PAYLOADS, SECRET, json_response, mock_client, recording

BASE = "https://anthropic.example.test/v1"


def _adapter(handler=None):
    config = WireConfig(base_url=BASE, model_id="model-alpha", api_key_resolver=lambda: SECRET)
    return AnthropicMessagesAdapter(config, http_client=mock_client(handler) if handler else None)


def test_request_targets_messages_with_key_header_and_version():
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["anthropic_messages"]))
    _adapter(handler).complete(MESSAGES)

    (request,) = seen
    assert request.method == "POST"
    assert str(request.url) == f"{BASE}/messages"
    assert request.headers["x-api-key"] == SECRET
    assert request.headers["anthropic-version"] == ANTHROPIC_VERSION
    assert "authorization" not in request.headers


@pytest.mark.parametrize(
    "base_url",
    ["https://api.anthropic.com", "https://api.anthropic.com/", "https://api.anthropic.com/v1"],
)
def test_version_segment_is_added_only_when_the_base_lacks_it(base_url):
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["anthropic_messages"]))
    config = WireConfig(base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: SECRET)
    AnthropicMessagesAdapter(config, http_client=mock_client(handler)).complete(MESSAGES)

    assert str(seen[0].url) == "https://api.anthropic.com/v1/messages"


def test_system_prompt_is_extracted_to_top_level_and_max_tokens_is_sent():
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["anthropic_messages"]))
    _adapter(handler).complete(MESSAGES, max_tokens=256, temperature=0.1)

    body = json.loads(seen[0].content)
    assert body["model"] == "model-alpha"
    assert body["system"] == "Be brief."
    assert body["messages"] == [{"role": "user", "content": "ping"}]
    assert body["max_tokens"] == 256
    assert body["temperature"] == 0.1


def test_max_tokens_default_is_applied_because_the_api_requires_it():
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["anthropic_messages"]))
    _adapter(handler).complete([{"role": "user", "content": "ping"}])

    body = json.loads(seen[0].content)
    assert body["max_tokens"] == 4096
    assert "system" not in body
    assert "temperature" not in body


def test_parses_text_blocks_stop_reason_and_usage_with_cache_reads():
    payload = {
        "content": [
            {"type": "thinking", "thinking": "hidden"},
            {"type": "text", "text": "pong "},
            {"type": "text", "text": "back"},
        ],
        "stop_reason": "max_tokens",
        "usage": {"input_tokens": 10, "output_tokens": 5, "cache_read_input_tokens": 6},
    }
    _, handler = recording(lambda request: json_response(200, payload))
    result = _adapter(handler).complete(MESSAGES)

    assert result.content == "pong back"
    assert result.finish_reason == "length"
    assert (result.usage.prompt_tokens, result.usage.completion_tokens, result.usage.total_tokens) == (10, 5, 15)
    assert result.usage.cached_tokens == 6


@pytest.mark.parametrize(
    "stop_reason,expected",
    [("end_turn", "stop"), ("tool_use", "tool_calls"), ("refusal", "content_filter"), ("unknown", "stop")],
)
def test_stop_reason_mapping(stop_reason, expected):
    payload = {"content": [{"type": "text", "text": "x"}], "stop_reason": stop_reason}
    _, handler = recording(lambda request: json_response(200, payload))

    assert _adapter(handler).complete(MESSAGES).finish_reason == expected


def test_bad_request_is_request_error_not_retryable():
    _, handler = recording(lambda request: json_response(400, {"type": "error", "error": {"message": "bad model"}}))

    with pytest.raises(WireRequestError) as info:
        _adapter(handler).complete(MESSAGES)
    assert info.value.retryable is False


def test_response_without_content_list_is_protocol_error():
    _, handler = recording(lambda request: json_response(200, {"stop_reason": "end_turn"}))

    with pytest.raises(WireProtocolError):
        _adapter(handler).complete(MESSAGES)
