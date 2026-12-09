"""Gemini native generateContent adapter: request shape, header auth, response parsing."""

from __future__ import annotations

import json

import pytest

from agent.transports.wire_adapters import GoogleGeminiAdapter, WireConfig, WireProtocolError

from .helpers import MESSAGES, OK_PAYLOADS, SECRET, json_response, mock_client, recording

BASE = "https://gemini.example.test/v1beta"


@pytest.mark.parametrize(
    "model_id,encoded_segment",
    [
        ("gemini-x?alt=sse", "gemini-x%3Falt%3Dsse"),
        ("tunedModels/abc", "tunedModels%2Fabc"),
        ("models/gemini-x?alt=sse", "gemini-x%3Falt%3Dsse"),
    ],
)
def test_model_id_is_percent_encoded_in_the_path(model_id, encoded_segment):
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["google_gemini"]))
    config = WireConfig(base_url=BASE, model_id=model_id, api_key_resolver=lambda: SECRET)
    GoogleGeminiAdapter(config, http_client=mock_client(handler)).complete(MESSAGES)

    (request,) = seen
    assert request.url.query == b""
    assert request.url.raw_path == f"/v1beta/models/{encoded_segment}:generateContent".encode()


def _adapter(handler=None, model_id="model-alpha"):
    config = WireConfig(base_url=BASE, model_id=model_id, api_key_resolver=lambda: SECRET)
    return GoogleGeminiAdapter(config, http_client=mock_client(handler) if handler else None)


def test_request_targets_generate_content_with_key_in_header_not_query():
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["google_gemini"]))
    _adapter(handler).complete(MESSAGES)

    (request,) = seen
    assert request.method == "POST"
    assert str(request.url) == f"{BASE}/models/model-alpha:generateContent"
    assert request.url.params.get("key") is None
    assert request.headers["x-goog-api-key"] == SECRET
    assert "authorization" not in request.headers


def test_system_prompt_becomes_system_instruction_and_roles_map_to_user_and_model():
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["google_gemini"]))
    _adapter(handler).complete([
        {"role": "system", "content": "Be brief."},
        {"role": "user", "content": "ping"},
        {"role": "assistant", "content": "pong"},
        {"role": "user", "content": "again"},
    ], max_tokens=128, temperature=0.5)

    body = json.loads(seen[0].content)
    assert body["systemInstruction"] == {"parts": [{"text": "Be brief."}]}
    assert body["contents"] == [
        {"role": "user", "parts": [{"text": "ping"}]},
        {"role": "model", "parts": [{"text": "pong"}]},
        {"role": "user", "parts": [{"text": "again"}]},
    ]
    assert body["generationConfig"] == {"maxOutputTokens": 128, "temperature": 0.5}


def test_unset_generation_options_and_system_prompt_are_omitted():
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["google_gemini"]))
    _adapter(handler).complete([{"role": "user", "content": "ping"}])

    body = json.loads(seen[0].content)
    assert "systemInstruction" not in body
    assert "generationConfig" not in body


def test_models_prefix_in_model_id_is_not_doubled():
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["google_gemini"]))
    _adapter(handler, model_id="models/model-alpha").complete(MESSAGES)

    assert str(seen[0].url) == f"{BASE}/models/model-alpha:generateContent"


def test_parses_text_parts_skipping_thoughts_and_maps_finish_and_usage():
    payload = {
        "candidates": [{
            "content": {"role": "model", "parts": [
                {"text": "hidden reasoning", "thought": True},
                {"text": "pong "},
                {"text": "back"},
            ]},
            "finishReason": "MAX_TOKENS",
        }],
        "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 2, "totalTokenCount": 9},
    }
    _, handler = recording(lambda request: json_response(200, payload))
    result = _adapter(handler).complete(MESSAGES)

    assert result.content == "pong back"
    assert result.finish_reason == "length"
    assert (result.usage.prompt_tokens, result.usage.completion_tokens, result.usage.total_tokens) == (7, 2, 9)


def test_safety_finish_maps_to_content_filter():
    payload = {"candidates": [{"content": {"parts": []}, "finishReason": "SAFETY"}]}
    _, handler = recording(lambda request: json_response(200, payload))

    assert _adapter(handler).complete(MESSAGES).finish_reason == "content_filter"


def test_response_without_candidates_reports_block_reason():
    payload = {"promptFeedback": {"blockReason": "SAFETY"}}
    _, handler = recording(lambda request: json_response(200, payload))

    with pytest.raises(WireProtocolError, match="blockReason=SAFETY"):
        _adapter(handler).complete(MESSAGES)
