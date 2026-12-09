"""The companion's config file: ``<companion dir>/config.json``.

Every key is optional. An unknown key or a wrong type is refused at load time, so a typo never
silently falls back to a default that runs the wrong engine or talks to the wrong project.
"""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

from companion.errors import ConfigError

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
        allowed = set(_STR_KEYS) | {"engine_argv", "relay_poll_seconds", "capabilities", "auto_approve_commands"}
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
        return cls(**values)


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
