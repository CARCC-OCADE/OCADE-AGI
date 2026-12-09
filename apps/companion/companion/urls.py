"""Where the companion may send its credentials.

Supabase is always reached over https. The engine is reached over https, or over plain http only when the
address is loopback: the engine's own API server speaks plain HTTP, so anything else would carry the engine
key in the clear. Config adds one more rule: a plain-http engine address must also be opted into explicitly.
"""

from urllib.parse import urlsplit

from companion.errors import ConfigError

LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def _host(url: str, name: str) -> str:
    try:
        host = urlsplit(url).hostname
    except ValueError as exc:
        raise ConfigError(f"{name} is not a valid URL") from exc
    if not host:
        raise ConfigError(f"{name} has no host")
    return host


def require_https(url: str, name: str) -> None:
    _host(url, name)
    if urlsplit(url).scheme != "https":
        raise ConfigError(f"{name} must be an https URL")


def require_engine_url(url: str) -> None:
    host = _host(url, "engine_base_url")
    scheme = urlsplit(url).scheme
    if scheme == "https" or (scheme == "http" and host in LOOPBACK_HOSTS):
        return
    raise ConfigError("engine_base_url must be https, or plain http to a loopback address")


def is_plain_http(url: str) -> bool:
    return urlsplit(url).scheme == "http"
