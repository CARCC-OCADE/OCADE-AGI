"""Reading Ocade' own credential stores (``auth.json``, the shared CARCC store) while other processes save them."""
from __future__ import annotations

import random
import time
from pathlib import Path
from typing import Any

from ocade_cli.auth_constants import AUTH_STORE_VERSION
from ocade_platform.host.facts import os_family

# A reader that opens the store while another process's ``os.replace`` swaps it in, or while a scanner holds it
# without read sharing, gets a bare ``PermissionError`` on Windows (the C runtime maps the sharing violation to
# EACCES); the file is intact a moment later. ~0.5 s in all, so a genuine ACL denial still raises, just later.
_READ_RETRY_DELAYS_S = (0.02, 0.04, 0.08, 0.1, 0.1, 0.1)


def read_store_text(path: Path) -> str:
    """``path.read_text`` (``utf-8-sig``) that rides out a transient Windows sharing hold: the reader-side twin of
    ``utils.files.atomic_replace``'s rename retry. Any other error, and any error off Windows, raises at once."""
    for delay in _READ_RETRY_DELAYS_S:
        try:
            return path.read_text(encoding="utf-8-sig")
        except PermissionError:
            if os_family() != "win32":
                raise
            time.sleep(delay + random.SystemRandom().uniform(0, 0.5 * delay))  # jitter: concurrent readers decorrelate
    return path.read_text(encoding="utf-8-sig")


def migrate_legacy_nous_auth_keys(raw: dict[str, Any]) -> None:
    """The Nous Portal was keyed ``nous`` in ``providers``, ``credential_pool`` and ``active_provider``
    before it became CARCC. Move those keys to ``carcc`` (an existing ``carcc`` entry wins); the store
    is rewritten under the new key on its next save."""
    for mapping in (raw.get("providers"), raw.get("credential_pool")):
        if isinstance(mapping, dict) and "nous" in mapping:
            mapping.setdefault("carcc", mapping.pop("nous"))
    if raw.get("active_provider") == "nous":
        raw["active_provider"] = "carcc"


def empty_auth_store() -> dict[str, Any]:
    return {"version": AUTH_STORE_VERSION, "providers": {}}
