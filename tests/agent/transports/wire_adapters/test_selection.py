"""Adapters chosen from existing ProviderProfile objects, with no second registry involved."""

from __future__ import annotations

import pytest

from agent.transports.wire_adapters import (
    AnthropicMessagesAdapter,
    GoogleGeminiAdapter,
    OpenAICompatibleAdapter,
    WireConfigError,
    adapter_from_profile,
    protocol_for_profile,
)
from providers.base import ProviderProfile

from .helpers import MESSAGES, OK_PAYLOADS, SECRET, json_response, mock_client, recording


def _profile(api_mode: str, base_url: str, **extra) -> ProviderProfile:
    return ProviderProfile(name=f"test-{api_mode}", api_mode=api_mode, base_url=base_url, **extra)


@pytest.mark.parametrize(
    "profile,expected_protocol,expected_cls",
    [
        (_profile("chat_completions", "https://api.example.test/v1"), "openai_compatible", OpenAICompatibleAdapter),
        (
            _profile("chat_completions", "https://generativelanguage.googleapis.com/v1beta"),
            "google_gemini",
            GoogleGeminiAdapter,
        ),
        (_profile("anthropic_messages", "https://api.anthropic.com"), "anthropic_messages", AnthropicMessagesAdapter),
    ],
)
def test_profile_api_mode_and_base_url_select_the_protocol(profile, expected_protocol, expected_cls):
    assert protocol_for_profile(profile) == expected_protocol
    adapter = adapter_from_profile(profile, model_id="model-alpha", api_key_resolver=lambda: SECRET)
    assert isinstance(adapter, expected_cls)


def test_profile_default_headers_and_base_url_carry_into_the_adapter_config():
    profile = _profile("chat_completions", "https://api.example.test/v1", default_headers={"X-Test": "1"})
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS["openai_compatible"]))
    adapter = adapter_from_profile(
        profile, model_id="model-alpha", api_key_resolver=lambda: SECRET, http_client=mock_client(handler),
    )

    assert adapter.config.default_headers == {"X-Test": "1"}
    assert adapter.complete(MESSAGES).content == "pong"
    assert str(seen[0].url) == "https://api.example.test/v1/chat/completions"
    assert seen[0].headers["x-test"] == "1"


def test_local_profile_needs_the_loopback_flag_to_use_plain_http():
    profile = _profile("chat_completions", "http://127.0.0.1:11434/v1")
    with pytest.raises(WireConfigError, match="https"):
        adapter_from_profile(profile, model_id="model-alpha", api_key_resolver=lambda: SECRET)

    adapter = adapter_from_profile(
        profile, model_id="model-alpha", api_key_resolver=lambda: SECRET, allow_insecure_loopback=True,
    )
    assert adapter.config.base_url == "http://127.0.0.1:11434/v1"


def test_unsupported_api_mode_has_no_adapter():
    with pytest.raises(WireConfigError, match="no wire adapter"):
        protocol_for_profile(_profile("bedrock_converse", "https://bedrock.example.test"))


def test_profile_without_base_url_is_rejected_at_config_time():
    with pytest.raises(WireConfigError, match="base_url"):
        adapter_from_profile(
            _profile("chat_completions", ""), model_id="model-alpha", api_key_resolver=lambda: SECRET,
        )
