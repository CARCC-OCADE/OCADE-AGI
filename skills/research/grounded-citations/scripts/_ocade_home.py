"""Resolve OCADE_HOME for standalone skill scripts.

Skill scripts may run outside the Ocade process (system Python, nix env,
CI) where ``ocade_constants`` is not importable.  This module provides the
same ``get_ocade_home()`` contract without requiring it on ``sys.path``.

When ``ocade_constants`` IS available it is used directly so profile
resolution and any future enhancements are picked up automatically.
"""

from __future__ import annotations

import os
from pathlib import Path

try:
    from ocade_constants import get_ocade_home
except (ModuleNotFoundError, ImportError):

    def get_ocade_home() -> Path:
        """Return the Ocade home directory (default: ``~/.ocade``)."""
        val = os.environ.get("OCADE_HOME", "").strip()
        return Path(val) if val else Path.home() / ".ocade"
