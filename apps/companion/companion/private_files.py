"""Files that hold task prompts, engine output or secrets are created 0600, whatever the umask is.

Windows does not use POSIX mode bits, so there the files keep the permissions of their folder.
"""

import os
from pathlib import Path

PRIVATE_MODE = 0o600


def create_private(path: Path) -> None:
    """Make ``path`` exist with mode 0600 (an existing file is tightened to it)."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.close(os.open(path, os.O_WRONLY | os.O_CREAT, PRIVATE_MODE))
    if os.name != "nt":
        os.chmod(path, PRIVATE_MODE)  # os.open's mode applies only on create, and the umask can narrow it


def write_private_text(path: Path, text: str) -> None:
    """Replace ``path`` with ``text`` atomically. The new file is 0600 from its first byte."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, PRIVATE_MODE)
    with os.fdopen(fd, "w", encoding="utf-8") as handle:
        handle.write(text)
    if os.name != "nt":
        os.chmod(tmp, PRIVATE_MODE)  # O_TRUNC keeps the mode of a leftover temp file
    os.replace(tmp, path)
