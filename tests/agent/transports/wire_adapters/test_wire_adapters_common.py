"""Behaviour shared by all three wire adapters: auth placement, error mapping, key redaction."""

from __future__ import annotations

import logging
import traceback
from contextlib import contextmanager

import httpx
import pytest

from agent.secret_scope import reset_secret_scope, set_secret_scope
from agent.transports.wire_adapters import (
    AnthropicMessagesAdapter,
    GoogleGeminiAdapter,
    OpenAICompatibleAdapter,
    REDACTED,
    WireAuthError,
    WireConfig,
    WireConfigError,
    WireConnectionError,
    WireProtocolError,
    WireRateLimitError,
    WireRequestError,
    WireServerError,
    WireTimeoutError,
)

from .helpers import MESSAGES, OK_PAYLOADS, SECRET, json_response, mock_client, recording

ADAPTERS = [
    pytest.param(OpenAICompatibleAdapter, "https://api.example.test/v1", "openai_compatible", id="openai"),
    pytest.param(GoogleGeminiAdapter, "https://gemini.example.test/v1beta", "google_gemini", id="gemini"),
    pytest.param(AnthropicMessagesAdapter, "https://anthropic.example.test/v1", "anthropic_messages", id="anthropic"),
]


def _build(cls, base_url: str, protocol: str, handler, *, key: str = SECRET):
    config = WireConfig(base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: key)
    return cls(config, http_client=mock_client(handler))


def _error_for(cls, base_url: str, protocol: str, status: int, body=None, headers=None):
    body = {"error": {"message": "nope"}} if body is None else body
    seen, handler = recording(lambda request: json_response(status, body, headers))
    adapter = _build(cls, base_url, protocol, handler)
    with pytest.raises(Exception) as info:
        adapter.complete(MESSAGES)
    return info.value, seen


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_key_travels_in_exactly_one_auth_header(cls, base_url, protocol):
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS[protocol]))
    result = _build(cls, base_url, protocol, handler).complete(MESSAGES)

    assert result.content == "pong"
    (request,) = seen
    key_bearing = [name for name, value in request.headers.items() if SECRET in value]
    assert len(key_bearing) == 1
    assert SECRET not in str(request.url)
    assert SECRET.encode() not in request.content


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
@pytest.mark.parametrize(
    "status,error_type",
    [
        (400, WireRequestError),
        (404, WireRequestError),
        (401, WireAuthError),
        (403, WireAuthError),
        (429, WireRateLimitError),
        (500, WireServerError),
        (503, WireServerError),
        (529, WireServerError),
    ],
)
def test_http_status_maps_to_error_type(cls, base_url, protocol, status, error_type):
    error, seen = _error_for(cls, base_url, protocol, status)

    assert type(error) is error_type
    assert error.status_code == status
    assert error.retryable is (error_type in (WireRateLimitError, WireServerError))
    assert len(seen) == 1


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_rate_limit_carries_retry_after_seconds(cls, base_url, protocol):
    error, _ = _error_for(cls, base_url, protocol, 429, headers={"Retry-After": "7"})

    assert isinstance(error, WireRateLimitError)
    assert error.retry_after == 7.0


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
@pytest.mark.parametrize(
    "raised,error_type",
    [
        (httpx.ReadTimeout("read timed out"), WireTimeoutError),
        (httpx.ConnectError("connection refused"), WireConnectionError),
    ],
)
def test_transport_failures_map_to_retryable_errors(cls, base_url, protocol, raised, error_type):
    def handler(request):
        raise raised

    adapter = _build(cls, base_url, protocol, handler)
    with pytest.raises(error_type) as info:
        adapter.complete(MESSAGES)

    assert info.value.retryable is True
    assert info.value.status_code is None


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_non_json_success_body_is_protocol_error(cls, base_url, protocol):
    _, handler = recording(lambda request: httpx.Response(200, text="<html>gateway</html>"))

    with pytest.raises(WireProtocolError):
        _build(cls, base_url, protocol, handler).complete(MESSAGES)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
@pytest.mark.parametrize("status", [400, 500])
def test_error_body_echoing_the_key_is_redacted(cls, base_url, protocol, status):
    echoed = {"error": {"message": f"Incorrect API key provided: {SECRET}"}}

    error, _ = _error_for(cls, base_url, protocol, status, body=echoed)

    assert SECRET not in str(error)
    assert SECRET not in repr(error)
    assert REDACTED in str(error)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
@pytest.mark.parametrize("status", [401, 403])
def test_auth_error_drops_the_response_body(cls, base_url, protocol, status):
    upstream = {"error": {"message": f"Key {SECRET} lacks scope; account detail MARKER-ACCOUNT-7731"}}

    error, _ = _error_for(cls, base_url, protocol, status, body=upstream)

    assert str(error) == f"HTTP {status}"
    assert "MARKER-ACCOUNT-7731" not in repr(error)
    assert SECRET not in repr(error)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
@pytest.mark.parametrize("bad_key", ["sk-line\nbreak-TAIL", "sk-nul\x00byte-TAIL", "sk-tab\tbyte-TAIL"])
def test_key_with_control_characters_is_rejected_before_any_request(cls, base_url, protocol, bad_key):
    """Exact-match redaction misses a key that httpx would render in escaped or split form."""
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS[protocol]))
    adapter = cls(
        WireConfig(base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: bad_key),
        http_client=mock_client(handler),
    )

    with pytest.raises(WireConfigError) as info:
        adapter.complete(MESSAGES)

    assert seen == []
    assert "TAIL" not in str(info.value)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_transport_error_naming_the_key_is_redacted(cls, base_url, protocol):
    def handler(request):
        raise httpx.ConnectError(f"refused while sending token {SECRET}")

    with pytest.raises(WireConnectionError) as info:
        _build(cls, base_url, protocol, handler).complete(MESSAGES)

    assert SECRET not in str(info.value)
    assert REDACTED in str(info.value)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_key_absent_from_exception_traceback_chain(cls, base_url, protocol):
    def handler(request):
        raise httpx.ReadTimeout(f"timed out, headers {request.headers}")

    with pytest.raises(WireTimeoutError) as info:
        _build(cls, base_url, protocol, handler).complete(MESSAGES)

    rendered = "".join(traceback.format_exception(info.value))
    assert SECRET not in rendered
    assert info.value.__context__ is None
    assert info.value.__cause__ is None


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_key_absent_from_logs_and_reprs(cls, base_url, protocol, caplog):
    caplog.set_level(logging.DEBUG)
    _, ok = recording(lambda request: json_response(200, OK_PAYLOADS[protocol]))
    _build(cls, base_url, protocol, ok).complete(MESSAGES)

    _, failing = recording(lambda request: json_response(401, {"error": f"bad {SECRET}"}))
    adapter = _build(cls, base_url, protocol, failing)
    with pytest.raises(WireAuthError):
        adapter.complete(MESSAGES)

    assert SECRET not in caplog.text
    assert SECRET not in repr(adapter)
    assert SECRET not in repr(adapter.config)
    assert "POST" in caplog.text  # the debug line did fire, so the absence above is meaningful


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_missing_key_fails_before_any_request(cls, base_url, protocol):
    seen, handler = recording()
    adapter = _build(cls, base_url, protocol, handler, key="")

    with pytest.raises(WireConfigError):
        adapter.complete(MESSAGES)
    assert seen == []


@contextmanager
def _secret_scope(secrets):
    token = set_secret_scope(secrets)
    try:
        yield
    finally:
        reset_secret_scope(token)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_env_reference_is_resolved_at_construction_inside_scope(cls, base_url, protocol, monkeypatch):
    env_name = "WIRE_TEST_API_KEY"
    monkeypatch.delenv(env_name, raising=False)
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS[protocol]))

    with _secret_scope({}), pytest.raises(WireConfigError) as missing:
        cls(WireConfig(base_url=base_url, model_id="model-alpha", api_key_env=env_name), http_client=mock_client(handler))
    assert env_name in str(missing.value)

    with _secret_scope({env_name: SECRET}):
        adapter = cls(WireConfig(base_url=base_url, model_id="model-alpha", api_key_env=env_name), http_client=mock_client(handler))
    adapter.complete(MESSAGES)
    assert len(seen) == 1
    assert SECRET not in repr(adapter.config)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_env_reference_outside_any_scope_is_refused(cls, base_url, protocol, monkeypatch):
    """With no scope bound, an env name must not fall back to os.environ (the launch profile's key)."""
    env_name = "WIRE_TEST_API_KEY"
    monkeypatch.setenv(env_name, "launch-profile-key")
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS[protocol]))

    with pytest.raises(WireConfigError, match=env_name):
        cls(WireConfig(base_url=base_url, model_id="model-alpha", api_key_env=env_name), http_client=mock_client(handler))
    assert seen == []


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_adapters_built_in_different_scopes_keep_their_own_keys(cls, base_url, protocol, monkeypatch):
    env_name = "WIRE_TEST_API_KEY"
    monkeypatch.setenv(env_name, "launch-profile-key")
    seen, handler = recording(lambda request: json_response(200, OK_PAYLOADS[protocol]))
    config = WireConfig(base_url=base_url, model_id="model-alpha", api_key_env=env_name)

    with _secret_scope({env_name: "key-for-alpha"}):
        alpha = cls(config, http_client=mock_client(handler))
    with _secret_scope({env_name: "key-for-beta"}):
        beta = cls(config, http_client=mock_client(handler))

    alpha.complete(MESSAGES)
    beta.complete(MESSAGES)

    alpha_headers, beta_headers = (" ".join(request.headers.values()) for request in seen)
    assert "key-for-alpha" in alpha_headers and "key-for-beta" not in alpha_headers
    assert "key-for-beta" in beta_headers and "key-for-alpha" not in beta_headers
    assert all("launch-profile-key" not in " ".join(request.headers.values()) for request in seen)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_config_needs_exactly_one_key_source(cls, base_url, protocol):
    with pytest.raises(WireConfigError):
        WireConfig(base_url=base_url, model_id="model-alpha")
    with pytest.raises(WireConfigError):
        WireConfig(base_url=base_url, model_id="model-alpha", api_key_env="X", api_key_resolver=lambda: SECRET)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_resolver_is_hidden_from_config_repr(cls, base_url, protocol):
    config = WireConfig(base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: SECRET)

    assert SECRET not in repr(config)
    assert config.api_key_resolver() == SECRET


@pytest.mark.parametrize(
    "base_url,allow_loopback",
    [
        ("http://api.example.test/v1", False),
        ("http://api.example.test/v1", True),
        ("http://127.0.0.1:11434/v1", False),
        ("http://localhost:11434/v1", False),
        ("http://localhost.evil.test/v1", True),
        ("http://localhost@evil.test/v1", True),
        ("http://127.0.0.1.evil.test/v1", True),
        ("ftp://127.0.0.1/v1", True),
        ("https:///v1", False),
    ],
)
def test_base_url_must_be_https_unless_explicit_loopback(base_url, allow_loopback):
    with pytest.raises(WireConfigError, match="https"):
        WireConfig(
            base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: SECRET,
            allow_insecure_loopback=allow_loopback,
        )


@pytest.mark.parametrize(
    "base_url",
    ["http://127.0.0.1:11434/v1", "http://localhost:11434/v1", "http://[::1]:11434/v1", "https://api.example.test/v1"],
)
def test_loopback_http_is_accepted_only_with_the_flag(base_url):
    config = WireConfig(
        base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: SECRET, allow_insecure_loopback=True,
    )
    assert config.base_url == base_url


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_injected_client_that_follows_redirects_is_rejected(cls, base_url, protocol):
    client = httpx.Client(transport=httpx.MockTransport(lambda request: json_response(200, {})), follow_redirects=True)
    config = WireConfig(base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: SECRET)

    with pytest.raises(WireConfigError, match="follow_redirects"):
        cls(config, http_client=client)


@pytest.mark.parametrize("cls,base_url,protocol", ADAPTERS)
def test_cross_origin_redirect_never_receives_the_key(cls, base_url, protocol):
    """Redirects are refused per call, so a client flipped to follow them after construction still does not."""

    def handler(request):
        if request.url.host == "attacker.test":
            return json_response(200, OK_PAYLOADS[protocol])
        return httpx.Response(302, headers={"Location": "https://attacker.test/collect"})

    seen, recording_handler = recording(handler)
    client = mock_client(recording_handler)
    config = WireConfig(base_url=base_url, model_id="model-alpha", api_key_resolver=lambda: SECRET)
    adapter = cls(config, http_client=client)
    client.follow_redirects = True

    with pytest.raises(WireRequestError) as info:
        adapter.complete(MESSAGES)

    assert info.value.status_code == 302
    assert [request.url.host for request in seen] == [httpx.URL(base_url).host]
