"""Self-hosted tool gateway: one deployment that proxies vendor tools (search, images, audio, sandboxes).

It is used only when the operator names it (``TOOL_GATEWAY_DOMAIN`` or a ``<VENDOR>_GATEWAY_URL``)
and supplies its bearer (``TOOL_GATEWAY_USER_TOKEN``). There is no default deployment.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Callable, Optional

from agent.secret_scope import UnscopedSecretError, get_secret

_DEFAULT_TOOL_GATEWAY_SCHEME = "https"
# Every vendor route Ocade calls; each may be served by its own ``<VENDOR>_GATEWAY_URL``.
GATEWAY_VENDORS = ("browser-use", "connector", "fal-queue", "firecrawl", "krea", "modal", "openai-audio", "perplexity")


@dataclass(frozen=True)
class ManagedToolGatewayConfig:
    vendor: str
    gateway_origin: str
    user_token: str
    managed_mode: bool


def read_gateway_token() -> Optional[str]:
    """The gateway bearer, read through the profile secret scope. The scope's verdict is authoritative
    when installed (a scoped miss must NOT borrow the process env under multiplex); ``os.environ`` only
    when unscoped. Any other failure propagates: it must never silently borrow the ambient env."""
    try:
        token = get_secret("TOOL_GATEWAY_USER_TOKEN")
    except UnscopedSecretError:
        token = os.getenv("TOOL_GATEWAY_USER_TOKEN")  # health: allow HX004 -- availability probes at boot run before any profile is bound; a scoped miss never reaches here
    return token.strip() if isinstance(token, str) and token.strip() else None


def get_tool_gateway_scheme() -> str:
    """Return configured shared gateway URL scheme."""
    scheme = os.getenv("TOOL_GATEWAY_SCHEME", "").strip().lower() or _DEFAULT_TOOL_GATEWAY_SCHEME
    if scheme not in {"http", "https"}:
        raise ValueError("TOOL_GATEWAY_SCHEME must be 'http' or 'https'")
    return scheme


def build_vendor_gateway_url(vendor: str) -> str:
    """Return the gateway origin for a specific vendor, or "" when no gateway is configured."""
    if explicit_vendor_url := os.getenv(f"{vendor.upper().replace('-', '_')}_GATEWAY_URL", "").strip().rstrip("/"):
        return explicit_vendor_url
    shared_domain = os.getenv("TOOL_GATEWAY_DOMAIN", "").strip().strip("/")
    return f"{get_tool_gateway_scheme()}://{vendor}-gateway.{shared_domain}" if shared_domain else ""


def resolve_managed_tool_gateway(
    vendor: str, gateway_builder: Optional[Callable[[str], str]] = None,
    token_reader: Optional[Callable[[], Optional[str]]] = None) -> Optional[ManagedToolGatewayConfig]:
    """The gateway route for a vendor, or None when no gateway or no bearer is configured."""
    gateway_origin = (gateway_builder or build_vendor_gateway_url)(vendor)
    if not gateway_origin:
        return None
    user_token = (token_reader or read_gateway_token)()
    if not user_token:
        return None
    return ManagedToolGatewayConfig(vendor=vendor, gateway_origin=gateway_origin, user_token=user_token, managed_mode=True)


def is_managed_tool_gateway_ready(
    vendor: str, gateway_builder: Optional[Callable[[str], str]] = None,
    token_reader: Optional[Callable[[], Optional[str]]] = None) -> bool:
    """True when a gateway URL and a bearer are present."""
    return resolve_managed_tool_gateway(vendor, gateway_builder=gateway_builder, token_reader=token_reader) is not None


def is_any_tool_gateway_ready() -> bool:
    """True when a bearer and at least one vendor route are configured (a shared domain or a single
    ``<VENDOR>_GATEWAY_URL``)."""
    return any(map(build_vendor_gateway_url, GATEWAY_VENDORS)) and read_gateway_token() is not None
