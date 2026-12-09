"""What the tray does after a task: leave the tray (``auto_hide``, the default) or stay until disabled.

The setting lives in its own file, ``<companion dir>/tray.json``, not in ``config.json``: the config
refuses unknown keys, and this is a local display preference. ``TrayVisibility`` is the decision, kept
free of pystray so it can be tested without a display.
"""

import json
import os
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path

from companion.errors import ConfigError

TRAY_MODE_FILE = "tray.json"


class TrayMode(Enum):
    AUTO_HIDE = "auto_hide"
    ALWAYS_ON = "always_on"


def load_tray_mode(directory: Path) -> TrayMode:
    """A missing file means ``auto_hide``. A file that does not parse, or names no mode, is an error."""
    path = directory / TRAY_MODE_FILE
    if not path.exists():
        return TrayMode.AUTO_HIDE
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise ConfigError(f"cannot read the tray setting at {path}") from exc
    try:
        return TrayMode(raw.get("mode") if isinstance(raw, dict) else None)
    except ValueError as exc:
        raise ConfigError("tray mode must be 'auto_hide' or 'always_on'") from exc


def save_tray_mode(directory: Path, mode: TrayMode) -> None:
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = directory / TRAY_MODE_FILE
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps({"mode": mode.value}, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


@dataclass
class TrayVisibility:
    """Whether the icon shows, decided on each refresh from the mode, the active tasks and the finished count.

    ``auto_hide``: the icon shows while a task runs and leaves the tray once a task has ended. A task
    that starts and ends between two refreshes still counts, because the finished count moved.
    ``always_on``: the icon shows, whatever has run.
    """

    shown: bool = True
    _finished_seen: int = field(default=0, repr=False)

    def update(self, *, mode: TrayMode, active_tasks: int, finished_tasks: int) -> bool:
        if mode is TrayMode.ALWAYS_ON or active_tasks:
            self.shown = True
        elif finished_tasks > self._finished_seen:
            self.shown = False
        self._finished_seen = finished_tasks
        return self.shown
