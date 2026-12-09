"""OpenAI-compatible chat completions adapter: request shape, auth header, response parsing."""

from __future__ import annotations

import json

import pytest

from agent.transports.wire_adapters import OpenAICompatibleAdapter, WireConfig, WireProtocolError

from .helpers import MESSAGES, SECRET, json_response, mock_client, recording

BASE = "https://api.example.test/v1/"


def _adapter(handler=None, base_url=BASE):
    config = WireConfig(base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: SECRET)
    return OpenAICompatibleAdapter(config, http_client=mock_client(handler) if handler else None)


def test_request_targets_chat_completions_with_bearer_auth_and_model_id():
    seen, handler = recording(lambda request: json_response(200, {"choices": [{"message": {"content": "x"}}]}))
    _adapter(handler).complete(MESSAGES, max_tokens=64, temperature=0.2)

    (request,) = seen
    assert request.method == "POST"
    assert str(request.url) == "https://api.example.test/v1/chat/completions"
    assert request.headers["authorization"] == f"Bearer {SECRET}"
    assert json.loads(request.content) == {
        "model": "model-alpha",
        "messages": [
            {"role": "system", "content": "Be brief."},
            {"role": "user", "content": "ping"},
        ],
        "max_tokens": 64,
        "temperature": 0.2,
    }


def test_optional_sampling_fields_are_omitted_when_unset():
    seen, handler = recording(lambda request: json_response(200, {"choices": [{"message": {"content": "x"}}]}))
    _adapter(handler).complete(MESSAGES)

    body = json.loads(seen[0].content)
    assert "max_tokens" not in body
    assert "temperature" not in body


def test_parses_content_finish_reason_and_usage():
    payload = {
        "choices": [{"message": {"role": "assistant", "content": "pong"}, "finish_reason": "length"}],
        "usage": {"prompt_tokens": 9, "completion_tokens": 4, "total_tokens": 13},
    }
    _, handler = recording(lambda request: json_response(200, payload))
    result = _adapter(handler).complete(MESSAGES)

    assert result.content == "pong"
    assert result.finish_reason == "length"
    assert result.tool_calls is None
    assert (result.usage.prompt_tokens, result.usage.completion_tokens, result.usage.total_tokens) == (9, 4, 13)


def test_null_content_becomes_empty_string_and_missing_usage_is_none():
    payload = {"choices": [{"message": {"role": "assistant", "content": None}, "finish_reason": "stop"}]}
    _, handler = recording(lambda request: json_response(200, payload))
    result = _adapter(handler).complete(MESSAGES)

    assert result.content == ""
    assert result.usage is None


@pytest.mark.parametrize("payload", [{"choices": []}, {"id": "no-choices"}, ["not", "an", "object"]])
def test_response_without_choices_is_protocol_error(payload):
    _, handler = recording(lambda request: json_response(200, payload))

    with pytest.raises(WireProtocolError):
        _adapter(handler).complete(MESSAGES)


def test_trailing_slash_on_base_url_does_not_double_up():
    seen, handler = recording(lambda request: json_response(200, {"choices": [{"message": {"content": "x"}}]}))
    _adapter(handler, base_url="https://api.example.test/v1").complete(MESSAGES)

    assert str(seen[0].url) == "https://api.example.test/v1/chat/completions"


@pytest.mark.parametrize(
    "messages",
    [
        [{"role": "tool", "content": "x"}],
        [{"role": "user", "content": None}],
        [{"role": "system", "content": "only a system prompt"}],
    ],
)
def test_invalid_messages_are_rejected_before_any_request(messages):
    seen, handler = recording()

    with pytest.raises(ValueError):
        _adapter(handler).complete(messages)
    assert seen == []
