"""Resolve OCADE_HOME for standalone skill scripts.

Skill scripts may run outside the Ocade process (e.g. system Python,
nix env, CI) where ``ocade_constants`` is not importable.  This module
provides the same ``get_ocade_home()`` and ``display_ocade_home()``
contracts as ``ocade_constants`` without requiring it on ``sys.path``.

When ``ocade_constants`` IS available it is used directly so that any
future enhancements (profile resolution, Docker detection, etc.) are
picked up automatically.  The fallback path replicates the core logic
from ``ocade_constants.py`` using only the stdlib.

All scripts under ``google-workspace/scripts/`` should import from here
instead of duplicating the ``OCADE_HOME = Path(os.getenv(...))`` pattern.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    from ocade_constants import display_ocade_home
    from ocade_constants import get_ocade_home
except (ModuleNotFoundError, ImportError):

    def get_ocade_home() -> Path:
        """Return the Ocade home directory (default: ~/.ocade).

        Mirrors ``ocade_constants.get_ocade_home()``."""
        val = os.environ.get("OCADE_HOME", "").strip()
        return Path(val) if val else Path.home() / ".ocade"

    def display_ocade_home() -> str:
        """Return a user-friendly ``~/``-shortened display string.

        Mirrors ``ocade_constants.display_ocade_home()``."""
        home = get_ocade_home()
        try:
            return "~/" + home.relative_to(Path.home()).as_posix()
        except ValueError:
            return str(home)
