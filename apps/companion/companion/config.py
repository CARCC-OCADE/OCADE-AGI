"""The companion's config file: ``<companion dir>/config.json``.

Every key is optional. An unknown key or a wrong type is refused at load time, so a typo never
silently falls back to a default that runs the wrong engine or talks to the wrong project.
"""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

from companion.errors import ConfigError
from companion.urls import is_plain_http, require_engine_url, require_https

TASK_BACKENDS = frozenset({"local", "supabase"})
_STR_KEYS = ("supabase_url", "publishable_key", "engine_base_url", "task_backend", "local_tasks_path", "website_url")


@dataclass(frozen=True)
class CompanionConfig:
    supabase_url: str | None = None
    publishable_key: str | None = None
    engine_base_url: str = "http://127.0.0.1:8642"
    engine_argv: tuple[str, ...] = ("ocade", "gateway", "run")
    task_backend: str = "local"
    local_tasks_path: str | None = None
    website_url: str | None = None
    relay_poll_seconds: float = 5.0
    allow_insecure_engine_http: bool = False  # opt-in: a plain-http engine address (loopback only)
    capabilities: frozenset[str] = field(default_factory=lambda: frozenset({"chat.run"}))
    auto_approve_commands: frozenset[str] = frozenset()  # exact commands the user lets run once; default denies all

    def __post_init__(self) -> None:
        if self.task_backend not in TASK_BACKENDS:
            raise ConfigError(f"task_backend must be one of {sorted(TASK_BACKENDS)}")
        if self.task_backend == "supabase" and not (self.supabase_url and self.publishable_key):
            raise ConfigError("task_backend 'supabase' needs supabase_url and publishable_key")
        if self.relay_poll_seconds <= 0:
            raise ConfigError("relay_poll_seconds must be positive")

    @classmethod
    def from_mapping(cls, raw: Mapping[str, Any]) -> "CompanionConfig":
        allowed = set(_STR_KEYS) | {"engine_argv", "relay_poll_seconds", "capabilities", "auto_approve_commands",
                                    "allow_insecure_engine_http"}
        unknown = sorted(set(raw) - allowed)
        if unknown:
            raise ConfigError(f"unknown config keys: {', '.join(unknown)}")
        values: dict[str, Any] = {}
        for key in _STR_KEYS:
            if key in raw:
                if raw[key] is not None and not isinstance(raw[key], str):
                    raise ConfigError(f"{key} must be a string")
                values[key] = raw[key]
        if "engine_argv" in raw:
            argv = raw["engine_argv"]
            if not isinstance(argv, list) or not argv or not all(isinstance(a, str) and a for a in argv):
                raise ConfigError("engine_argv must be a non-empty list of strings")
            values["engine_argv"] = tuple(argv)
        if "relay_poll_seconds" in raw:
            poll = raw["relay_poll_seconds"]
            if isinstance(poll, bool) or not isinstance(poll, (int, float)):
                raise ConfigError("relay_poll_seconds must be a number")
            values["relay_poll_seconds"] = float(poll)
        if "capabilities" in raw:
            caps = raw["capabilities"]
            if not isinstance(caps, list) or not all(isinstance(c, str) and c for c in caps):
                raise ConfigError("capabilities must be a list of non-empty strings")
            values["capabilities"] = frozenset(caps)
        if "auto_approve_commands" in raw:
            commands = raw["auto_approve_commands"]
            if not isinstance(commands, list) or not all(isinstance(c, str) and c.strip() for c in commands):
                raise ConfigError("auto_approve_commands must be a list of non-empty strings")
            values["auto_approve_commands"] = frozenset(c.strip() for c in commands)
        if "allow_insecure_engine_http" in raw:
            if not isinstance(raw["allow_insecure_engine_http"], bool):
                raise ConfigError("allow_insecure_engine_http must be true or false")
            values["allow_insecure_engine_http"] = raw["allow_insecure_engine_http"]
        cls._check_urls(values)
        return cls(**values)

    @staticmethod
    def _check_urls(values: dict[str, Any]) -> None:
        supabase_url = values.get("supabase_url")
        if supabase_url is not None:
            require_https(supabase_url, "supabase_url")
        engine_url = values.get("engine_base_url")
        if engine_url is not None:
            require_engine_url(engine_url)
            if is_plain_http(engine_url) and not values.get("allow_insecure_engine_http", False):
                raise ConfigError("engine_base_url is plain http: set allow_insecure_engine_http to allow a "
                                  "loopback engine")


def load_config(path: Path) -> CompanionConfig:
    """Read the config file; a missing file means every default."""
    if not path.exists():
        return CompanionConfig()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ConfigError(f"cannot read companion config at {path}") from exc
    if not isinstance(raw, dict):
        raise ConfigError("companion config must be a JSON object")
    return CompanionConfig.from_mapping(raw)
