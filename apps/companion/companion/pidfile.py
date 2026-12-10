"""Which companion process is running for this OCADE home, proven by an OS file lock.

``ocade-companion run`` writes its PID to ``<companion dir>/companion.pid`` and holds an exclusive,
non-blocking lock on that file until it exits. Another process (the uninstaller) learns the PID only
while the lock is held: a file whose lock can be taken is stale, whatever PID it names. The lock is
the identity proof, so no process is ever found by matching argv (HX003) and a reused PID is never
signalled.

On Windows the lock covers one byte far past the PID text, because ``msvcrt`` locks are mandatory
and a lock on the text would stop the uninstaller from reading it.
"""

import os
import sys
from pathlib import Path
from typing import IO

PID_FILE = "companion.pid"
_WINDOWS_LOCK_OFFSET = 4096


def _try_lock(handle: IO[str]) -> bool:
    if sys.platform == "win32":
        import msvcrt

        handle.seek(_WINDOWS_LOCK_OFFSET)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            return False
        return True
    import fcntl

    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    return True


def _unlock(handle: IO[str]) -> None:
    if sys.platform == "win32":
        import msvcrt

        handle.seek(_WINDOWS_LOCK_OFFSET)
        msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        return
    import fcntl

    fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


class RunLock:
    """Held by ``run`` for its whole life; ``acquire`` is False when another companion holds it."""

    def __init__(self, directory: Path) -> None:
        self._path = directory / PID_FILE
        self._handle: IO[str] | None = None

    def acquire(self) -> bool:
        self._path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        handle = open(self._path, "a+", encoding="utf-8")  # held open until release()
        if not _try_lock(handle):
            handle.close()
            return False
        handle.seek(0)
        handle.truncate()
        handle.write(f"{os.getpid()}\n")
        handle.flush()
        self._handle = handle
        return True

    def release(self) -> None:
        handle, self._handle = self._handle, None
        if handle is None:
            return
        _unlock(handle)
        handle.close()  # Windows cannot delete a file that is still open
        self._path.unlink(missing_ok=True)


def running_pid(directory: Path) -> int | None:
    """The PID of the companion that holds the lock, or None when no companion is running."""
    path = directory / PID_FILE
    try:
        handle = open(path, encoding="utf-8")  # closed in finally
    except FileNotFoundError:
        return None
    try:
        if _try_lock(handle):
            _unlock(handle)
            return None
        handle.seek(0)
        text = handle.read().strip()
        return int(text) if text.isdigit() else None
    finally:
        handle.close()
