"""Configuration and availability gate for connector tools.

Availability fails closed; the gateway remains authoritative for entitlement and route availability.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Callable, Optional

logger = logging.getLogger(__name__)

__all__ = [
    "MAX_CALLS_PER_DISPATCH",
    "ConnectorConfig",
    "connectors_available",
    "ensure_guest_identity",
    "guest_identity_pending",
    "load_config",
]

# Context cap, not a wire limit; the gateway batch cap is deliberately unreachable.
MAX_CALLS_PER_DISPATCH = 10

_FALSE_STRINGS = frozenset({"false", "0", "no", "off", ""})


@dataclass(frozen=True)
class ConnectorConfig:

    enabled: bool = True

    @classmethod
    def from_raw(cls, raw: Any) -> ConnectorConfig:
        """Malformed configuration falls back to the enabled default."""
        if isinstance(raw, bool):
            return cls(enabled=raw)
        if isinstance(raw, dict):
            return cls(enabled=_coerce_bool(raw.get("enabled"), True))
        return cls()


def _coerce_bool(value: Any, fallback: bool) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return fallback
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() not in _FALSE_STRINGS
    return fallback


def load_config() -> ConnectorConfig:
    try:
        from ocade_cli.config import load_config_readonly as _load

        cfg = _load() or {}
        tools_cfg = cfg.get("tools") if isinstance(cfg.get("tools"), dict) else {}
        if not isinstance(tools_cfg, dict):
            tools_cfg = {}
        return ConnectorConfig.from_raw(tools_cfg.get("connectors"))
    except Exception as e:
        logger.debug("Failed to load connector config: %s", e)
        return ConnectorConfig.from_raw(None)


def managed_tools_rolled_out() -> bool:
    """Hosted connectors have no service behind them in this build: never rolled out."""
    return False


def connectors_available(
    config_loader: Optional[Callable[[], ConnectorConfig]] = None,
    entitlement_check: Optional[Callable[[], bool]] = None,
) -> bool:
    """Fail closed so availability failures do not become model-visible errors.

    The one gate for the hosted connectors surface, and the tool's ``check_fn``: outside it the tool
    is not in the schema at all. With no hosted service, only an explicit *entitlement_check* can
    open it."""
    try:
        resolved_loader = config_loader or load_config
        if not resolved_loader().enabled:
            return False
        return bool(entitlement_check()) if entitlement_check is not None else False
    except Exception as e:
        logger.debug("Connector availability check failed: %s", e)
        return False


def guest_identity_pending() -> bool:
    """No hosted identity can be created in this build."""
    return False


_SETUP_FAILED = "Hosted connectors are not available. "


def guest_setup_failure() -> Optional[str]:
    """Hosted connectors never set up an identity, so there is no failure to report."""
    return None


def ensure_guest_identity() -> Optional[str]:
    """Hosted connectors have no identity service: the first hosted action is refused."""
    return _SETUP_FAILED.strip()


def operation_session_key(session_id: Optional[str]) -> str:
    """The key an operation is registered under: the gateway session key the RPCs look up by
    (``OCADE_SESSION_KEY``), falling back to the agent's session id where no gateway bound one.
    The agent id alone is wrong on the desktop: compaction rotates it mid-turn while the gateway
    key stays, and a card keyed by the old id can no longer be driven."""
    from gateway.session_context import get_session_env

    return get_session_env("OCADE_SESSION_KEY", "") or str(session_id or "")


def session_platform() -> str:
    from gateway.session_context import get_session_env

    platform = get_session_env("OCADE_SESSION_PLATFORM", "") or get_session_env("OCADE_SESSION_SOURCE", "")
    return str(platform or "").strip().lower()
