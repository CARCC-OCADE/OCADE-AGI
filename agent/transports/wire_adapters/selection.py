"""Choose a wire adapter for a ProviderProfile already in the ``providers`` registry.

The protocol table below is a fixed dispatch table over the three wire protocols, not a provider
registry: providers stay declared once, as profiles. A profile's ``api_mode`` (plus the Gemini
base-URL check the chat_completions facade needs) names the protocol.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Callable

import httpx

from agent.gemini_urls import is_native_gemini_base_url

from .anthropic_messages import AnthropicMessagesAdapter
from .base import WireAdapter, WireConfig, WireConfigError
from .google_gemini import GoogleGeminiAdapter
from .openai_compatible import OpenAICompatibleAdapter

if TYPE_CHECKING:
    from providers.base import ProviderProfile

PROTOCOL_ADAPTERS: dict[str, type[WireAdapter]] = {
    cls.protocol: cls for cls in (OpenAICompatibleAdapter, GoogleGeminiAdapter, AnthropicMessagesAdapter)
}


def protocol_for_profile(profile: ProviderProfile) -> str:
    """Wire protocol a profile speaks. Raises WireConfigError for api_modes with no adapter here."""
    if profile.api_mode == "anthropic_messages":
        return "anthropic_messages"
    if profile.api_mode == "chat_completions":
        return "google_gemini" if is_native_gemini_base_url(profile.base_url) else "openai_compatible"
    raise WireConfigError(f"provider {profile.name!r} api_mode {profile.api_mode!r} has no wire adapter")


def adapter_from_profile(
    profile: ProviderProfile,
    *,
    model_id: str,
    api_key_env: str = "",
    api_key_resolver: Callable[[], str] | None = None,
    http_client: httpx.Client | None = None,
    allow_insecure_loopback: bool = False,
) -> WireAdapter:
    """Build the adapter for *profile* using its base URL and default headers."""
    config = WireConfig(
        base_url=profile.base_url,
        model_id=model_id,
        api_key_env=api_key_env,
        api_key_resolver=api_key_resolver,
        default_headers=dict(profile.default_headers),
        allow_insecure_loopback=allow_insecure_loopback,
    )
    return PROTOCOL_ADAPTERS[protocol_for_profile(profile)](config, http_client=http_client)
