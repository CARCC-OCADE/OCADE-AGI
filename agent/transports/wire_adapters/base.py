"""Shared shapes for the wire adapters: config, request, error taxonomy and key redaction.

A wire adapter is a plain HTTP client for one provider protocol. It owns the URL, the body
shape, the auth header and error mapping for a text completion. It never owns the key: the key
is resolved once when the adapter is built (an env name, from the bound secret scope) or at send
time (a resolver), placed only in the outgoing headers, and scrubbed from any
upstream text before it reaches an exception.
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Callable, ClassVar, Mapping, Sequence
from urllib.parse import urlsplit

import httpx

from agent.retry_utils import parse_retry_after_seconds
from agent.secret_scope import current_secret_scope, get_secret_str
from agent.transports.types import NormalizedResponse

logger = logging.getLogger(__name__)

DEFAULT_TIMEOUT_SECONDS = 60.0
REDACTED = "[redacted]"
_ERROR_BODY_CHARS = 300
_ROLES = frozenset({"system", "user", "assistant"})


class WireError(Exception):
    """Base for every failure an adapter raises. Messages never contain the API key."""

    retryable: ClassVar[bool] = False

    def __init__(self, message: str, *, status_code: int | None = None, retry_after: float | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.retry_after = retry_after


class WireConfigError(WireError):
    """The adapter was built or called without what it needs (no key, no URL, bad message shape)."""


class WireAuthError(WireError):
    """HTTP 401/403: the key was rejected or lacks access."""


class WireRequestError(WireError):
    """HTTP 4xx other than auth/rate-limit: the request itself is wrong (bad model, bad body)."""


class WireRateLimitError(WireError):
    """HTTP 429. ``retry_after`` carries the server's Retry-After in seconds when it sent one."""

    retryable = True


class WireServerError(WireError):
    """HTTP 5xx: the provider failed or is overloaded."""

    retryable = True


class WireTimeoutError(WireError):
    """The request timed out before a response arrived."""

    retryable = True


class WireConnectionError(WireError):
    """The connection failed before a response arrived (DNS, refused, reset, TLS)."""

    retryable = True


class WireProtocolError(WireError):
    """HTTP succeeded but the body is not the shape the protocol promises."""


@dataclass(frozen=True)
class WireConfig:
    """What an adapter needs to talk to one endpoint.

    The key is referenced, never stored: either ``api_key_env`` (an environment variable name, read
    once when the adapter is built from the bound profile secret scope) or ``api_key_resolver`` (a
    callable returning the key, called at each request). Exactly one must be set.
    """

    base_url: str
    model_id: str
    api_key_env: str = ""
    api_key_resolver: Callable[[], str] | None = field(default=None, repr=False, compare=False)
    timeout: float = DEFAULT_TIMEOUT_SECONDS
    default_headers: Mapping[str, str] = field(default_factory=dict)
    # Credentials travel in headers, so the base URL must be https. Plain http is allowed only for a
    # loopback host, and only when the caller sets this flag for a local server it trusts.
    allow_insecure_loopback: bool = False

    def __post_init__(self) -> None:
        if not self.base_url.strip():
            raise WireConfigError("base_url is required")
        if not self.model_id.strip():
            raise WireConfigError("model_id is required")
        if bool(self.api_key_env) == (self.api_key_resolver is not None):
            raise WireConfigError("set exactly one of api_key_env or api_key_resolver")
        if self.timeout <= 0:
            raise WireConfigError("timeout must be positive")
        _require_secure_base_url(self.base_url.strip(), allow_insecure_loopback=self.allow_insecure_loopback)


_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "::1", "localhost"})


def _require_secure_base_url(base_url: str, *, allow_insecure_loopback: bool) -> None:
    """Reject any base URL that would send a credential over cleartext to a non-loopback host.

    ``hostname`` is the parsed host, so userinfo (``localhost@evil.test``) and suffixes
    (``localhost.evil.test``) cannot pass as loopback.
    """
    parts = urlsplit(base_url)
    host = parts.hostname
    if parts.scheme == "https" and host:
        return
    if parts.scheme == "http" and host in _LOOPBACK_HOSTS and allow_insecure_loopback:
        return
    raise WireConfigError(
        "base_url must be an https:// URL with a host; http:// is accepted only for a loopback host "
        "with allow_insecure_loopback=True",
    )


@dataclass(frozen=True)
class WireRequest:
    """A request before auth is applied. Holds no credential, so it is safe to inspect and log."""

    url: str
    body: dict[str, Any]


def resolve_api_key(config: WireConfig) -> str:
    """Return the key for *config*. Raises WireConfigError (no request is sent) when it is empty.

    An ``api_key_env`` name is read only from the bound profile secret scope. With no scope bound,
    ``get_secret`` would fall back to ``os.environ``, which holds the launch profile's key.
    """
    if config.api_key_resolver is not None:
        key = config.api_key_resolver()
    else:
        if current_secret_scope() is None:
            raise WireConfigError(
                f"{config.api_key_env} is read from the profile secret scope; build the adapter inside it "
                "or pass api_key_resolver",
            )
        key = get_secret_str(config.api_key_env, "")
    key = (key or "").strip()
    if not key:
        source = config.api_key_env or "api_key_resolver"
        raise WireConfigError(f"no API key available from {source}")
    if not key.isprintable():
        # Redaction matches the exact key text; a control character lets httpx render it differently.
        raise WireConfigError("API key contains non-printable characters")
    return key


def redact(text: str, secret: str) -> str:
    """Replace every occurrence of *secret* in *text*. An empty secret leaves text untouched."""
    return text.replace(secret, REDACTED) if secret else text


def normalize_messages(messages: Sequence[Mapping[str, str]]) -> list[tuple[str, str]]:
    """Validate ``{"role", "content"}`` text messages into ``(role, content)`` pairs."""
    out: list[tuple[str, str]] = []
    for message in messages:
        role = message.get("role")
        content = message.get("content")
        if role not in _ROLES or not isinstance(content, str):
            raise ValueError("each message needs role in system/user/assistant and string content")
        out.append((role, content))
    if not any(role != "system" for role, _ in out):
        raise ValueError("at least one user or assistant message is required")
    return out


def status_error(response: httpx.Response, secret: str) -> WireError:
    """Map a non-2xx response to a WireError. The upstream body is scrubbed of the key and truncated.

    A 401/403 body is dropped entirely: auth failures are where providers echo the key or account
    details, and exact-match scrubbing cannot catch every rendering of them.
    """
    status = response.status_code
    if status in (401, 403):
        return WireAuthError(f"HTTP {status}", status_code=status)
    detail = redact(response.text, secret)[:_ERROR_BODY_CHARS]
    message = f"HTTP {status}: {detail}"
    if status == 429:
        retry_after = parse_retry_after_seconds(response.headers)
        return WireRateLimitError(message, status_code=status, retry_after=retry_after)
    if status >= 500:
        return WireServerError(message, status_code=status)
    return WireRequestError(message, status_code=status)


def require_object(payload: Any, what: str) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise WireProtocolError(f"{what} is not a JSON object")
    return payload


class WireAdapter(ABC):
    """One provider protocol, text completions only.

    Subclasses define the URL, body, auth headers and response parsing. The shared ``complete``
    resolves the key, sends the request, maps failures and returns a NormalizedResponse.
    """

    protocol: ClassVar[str]

    def __init__(self, config: WireConfig, *, http_client: httpx.Client | None = None) -> None:
        if http_client is not None and http_client.follow_redirects:
            # A redirect would resend the auth header to whatever host the provider points at.
            raise WireConfigError("an injected http_client must not set follow_redirects")
        self._config = config
        self._http = http_client
        # An env name is resolved here, inside the caller's secret scope, and never again.
        self._env_key = resolve_api_key(config) if config.api_key_env else None

    @property
    def config(self) -> WireConfig:
        return self._config

    def __repr__(self) -> str:
        return f"{type(self).__name__}(base_url={self._config.base_url!r}, model_id={self._config.model_id!r})"

    @abstractmethod
    def build_request(
        self, messages: Sequence[Mapping[str, str]], *, max_tokens: int | None = None, temperature: float | None = None,
    ) -> WireRequest:
        """URL and body for a completion. Carries no credential."""

    @abstractmethod
    def request_headers(self, api_key: str) -> dict[str, str]:
        """Protocol headers that carry the key. Called only inside ``complete``."""

    @abstractmethod
    def parse_response(self, payload: Any) -> NormalizedResponse:
        """Turn a 2xx JSON body into a NormalizedResponse, or raise WireProtocolError."""

    def complete(
        self, messages: Sequence[Mapping[str, str]], *, max_tokens: int | None = None, temperature: float | None = None,
    ) -> NormalizedResponse:
        request = self.build_request(messages, max_tokens=max_tokens, temperature=temperature)
        api_key = self._env_key if self._env_key is not None else resolve_api_key(self._config)
        payload = self._post(request, api_key)
        return self.parse_response(payload)

    def _client(self) -> httpx.Client:
        if self._http is None:
            self._http = httpx.Client(timeout=self._config.timeout)
        return self._http

    def _post(self, request: WireRequest, api_key: str) -> Any:
        headers = {**self._config.default_headers, **self.request_headers(api_key)}
        failure: WireError | None = None
        try:
            response = self._client().post(
                request.url, headers=headers, json=request.body, follow_redirects=False,
            )
        except httpx.TimeoutException as exc:
            failure = WireTimeoutError(redact(f"request timed out: {exc}", api_key))
        except httpx.HTTPError as exc:
            failure = WireConnectionError(redact(f"connection failed: {exc}", api_key))
        # Raised outside the except blocks so no httpx exception (its request holds the headers) is chained.
        if failure is not None:
            raise failure
        logger.debug("wire %s POST %s -> %s", self.protocol, request.url, response.status_code)
        # Redirects are not followed, so a 3xx is a failure here, not a body to parse.
        if response.status_code >= 300:
            raise status_error(response, api_key)
        try:
            return response.json()
        except ValueError:
            raise WireProtocolError(
                f"HTTP {response.status_code} body is not JSON", status_code=response.status_code,
            ) from None
