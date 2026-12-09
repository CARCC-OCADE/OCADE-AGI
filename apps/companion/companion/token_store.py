"""Secret storage: the OS keyring first, a 0600 file under the companion dir as fallback.

A secret is stored under an account name (``device-token``, ``engine-key``). The keyring is used when
a backend exists; when none does (headless Linux, no Secret Service), the value goes to
``<companion dir>/<account>.secret`` with mode 0600. Values are never printed, logged or put in
exception text.
"""

import os
import stat
from contextlib import suppress
from pathlib import Path

import keyring
from keyring.backend import KeyringBackend
from keyring.errors import KeyringError

from companion.errors import TokenStoreError
from companion.private_files import PRIVATE_MODE, write_private_text
from companion.redact import register_secret

SERVICE_NAME = "ocade-companion"
DEVICE_TOKEN_ACCOUNT = "device-token"
ENGINE_KEY_ACCOUNT = "engine-key"
_ACCOUNT_NAMES = frozenset({DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT})


class TokenStore:
    """Reads and writes companion secrets.

    ``backend`` is injectable so tests use an in-memory keyring instead of the desktop's; when it is
    None the process keyring is resolved at call time.
    """

    def __init__(self, directory: Path, backend: KeyringBackend | None = None) -> None:
        self._dir = directory
        self._backend = backend

    def _keyring(self) -> KeyringBackend:
        return self._backend if self._backend is not None else keyring.get_keyring()

    def _file_for(self, account: str) -> Path:
        if account not in _ACCOUNT_NAMES:
            raise TokenStoreError("unknown secret account")
        return self._dir / f"{account}.secret"

    def save(self, account: str, value: str) -> str:
        """Store ``value``; returns ``"keyring"`` or ``"file"`` to say where it went."""
        if not value:
            raise TokenStoreError("refusing to store an empty secret")
        register_secret(value)
        path = self._file_for(account)
        try:
            self._keyring().set_password(SERVICE_NAME, account, value)
        except KeyringError:
            write_private_text(path, value)
            return "file"
        path.unlink(missing_ok=True)
        return "keyring"

    def load(self, account: str) -> str | None:
        """The stored value, or None when nothing is stored in either place."""
        path = self._file_for(account)
        try:
            value = self._keyring().get_password(SERVICE_NAME, account)
        except KeyringError:
            value = None
        if value is None and path.exists():
            _require_private(path)
            value = path.read_text(encoding="utf-8").strip() or None
        if value:
            register_secret(value)
        return value

    def delete(self, account: str) -> None:
        path = self._file_for(account)
        with suppress(KeyringError):  # no backend, or nothing stored there: the file is the other copy
            self._keyring().delete_password(SERVICE_NAME, account)
        path.unlink(missing_ok=True)


def _require_private(path: Path) -> None:
    """A fallback secret that another local user can read is not used; the fix is named, the value is not shown."""
    if os.name == "nt":
        return
    mode = stat.S_IMODE(path.stat().st_mode)
    if mode != PRIVATE_MODE:
        raise TokenStoreError(f"{path} has mode {mode:04o}; it must be 0600 (run: chmod 600 {path})")
