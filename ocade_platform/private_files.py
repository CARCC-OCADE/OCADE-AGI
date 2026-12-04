"""Create credential files with owner-restricted access before their first byte is written."""
from __future__ import annotations

import os
import secrets
from importlib import import_module
from pathlib import Path


def open_private_file(path: Path) -> int:
    """Create a new file exclusively; return a descriptor owned by the caller.

    POSIX uses mode 0600. Windows uses a protected DACL granting only the current
    account, SYSTEM and Administrators, independent of the parent directory ACL.
    Missing Windows security support fails closed rather than inheriting public access.
    """
    if os.name != "nt":
        return os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    security = import_module("win32security")
    api = import_module("win32api")
    con = import_module("win32con")
    files = import_module("win32file")
    crt = import_module("msvcrt")
    token = security.OpenProcessToken(api.GetCurrentProcess(), con.TOKEN_QUERY)
    try:
        sid = security.ConvertSidToStringSid(security.GetTokenInformation(token, security.TokenUser)[0])
    finally:
        token.Close()
    descriptor = security.ConvertStringSecurityDescriptorToSecurityDescriptor(
        f"D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;{sid})", security.SDDL_REVISION_1)
    attributes = security.SECURITY_ATTRIBUTES()
    attributes.SECURITY_DESCRIPTOR = descriptor
    try:
        handle = files.CreateFile(str(path), con.GENERIC_WRITE, 0, attributes,
                                  con.CREATE_NEW, con.FILE_ATTRIBUTE_NORMAL, None)
    except import_module("pywintypes").error as exc:
        raise import_module("ctypes").WinError(exc.winerror) from exc
    try:
        fd = crt.open_osfhandle(int(handle), os.O_WRONLY | os.O_BINARY)
    except BaseException:
        handle.Close()
        raise
    handle.Detach()
    return fd


def private_tempfile(directory: str, *, prefix: str, suffix: str) -> tuple[int, str]:
    """Create an unpredictable, exclusive, owner-restricted staging file."""
    for _ in range(128):
        path = Path(directory) / f"{prefix}{secrets.token_hex(16)}{suffix}"
        try:
            return open_private_file(path), str(path)
        except FileExistsError:
            continue
    raise FileExistsError("Could not allocate a unique private staging file")
