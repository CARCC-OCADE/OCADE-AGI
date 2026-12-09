"""Where the companion keeps its state.

Resolved on every call, never at import time: one process can be pointed at a different OCADE home
by tests, and the companion must never touch ``~/.ocade`` from a test run.
"""

import os
from pathlib import Path


def ocade_home() -> Path:
    """The OCADE home: ``$OCADE_HOME`` when set, else ``~/.ocade``."""
    raw = os.environ.get("OCADE_HOME", "").strip()
    # health: allow HX001 -- standalone package: it cannot import ocade_constants without the whole agent; this mirrors the installer's default
    return Path(raw).expanduser() if raw else Path.home() / ".ocade"


def companion_dir() -> Path:
    """The companion's own folder under the OCADE home (config, secrets fallback, kill switch, logs)."""
    return ocade_home() / "companion"
