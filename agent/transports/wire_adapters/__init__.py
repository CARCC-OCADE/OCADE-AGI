"""Wire adapters: plain HTTP clients for the three provider protocols, text completions only.

- ``base``: WireConfig (key referenced, never stored), WireRequest, WireAdapter ABC, the WireError
  taxonomy and key redaction.
- ``openai_compatible``: chat completions with Bearer auth.
- ``google_gemini``: native generateContent with ``x-goog-api-key``.
- ``anthropic_messages``: Messages API with ``x-api-key``.
- ``selection``: PROTOCOL_ADAPTERS dispatch table and ``adapter_from_profile`` over the existing
  ProviderProfile registry.

Adapters do not register as ProviderTransports; the transport registry keeps its api_mode keys.
"""

from agent.transports.wire_adapters.anthropic_messages import ANTHROPIC_VERSION, AnthropicMessagesAdapter
from agent.transports.wire_adapters.base import (
    DEFAULT_TIMEOUT_SECONDS,
    REDACTED,
    WireAdapter,
    WireAuthError,
    WireConfig,
    WireConfigError,
    WireConnectionError,
    WireError,
    WireProtocolError,
    WireRateLimitError,
    WireRequest,
    WireRequestError,
    WireServerError,
    WireTimeoutError,
    redact,
    resolve_api_key,
)
from agent.transports.wire_adapters.google_gemini import GoogleGeminiAdapter
from agent.transports.wire_adapters.openai_compatible import OpenAICompatibleAdapter
from agent.transports.wire_adapters.selection import (
    PROTOCOL_ADAPTERS,
    adapter_from_profile,
    protocol_for_profile,
)

__all__ = [
    "ANTHROPIC_VERSION",
    "DEFAULT_TIMEOUT_SECONDS",
    "PROTOCOL_ADAPTERS",
    "REDACTED",
    "AnthropicMessagesAdapter",
    "GoogleGeminiAdapter",
    "OpenAICompatibleAdapter",
    "WireAdapter",
    "WireAuthError",
    "WireConfig",
    "WireConfigError",
    "WireConnectionError",
    "WireError",
    "WireProtocolError",
    "WireRateLimitError",
    "WireRequest",
    "WireRequestError",
    "WireServerError",
    "WireTimeoutError",
    "adapter_from_profile",
    "protocol_for_profile",
    "redact",
    "resolve_api_key",
]
