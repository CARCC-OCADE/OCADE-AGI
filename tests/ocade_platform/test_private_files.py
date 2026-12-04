"""Native-host proof that credential files are private from creation."""
import os
import stat

import pytest

from ocade_platform.private_files import open_private_file


def test_create_is_exclusive_and_preserves_existing_contents(tmp_path):
    path = tmp_path / "credential"
    with os.fdopen(open_private_file(path), "wb") as stream:
        stream.write(b"synthetic-credential")
    with pytest.raises(OSError):
        open_private_file(path)
    assert path.read_bytes() == b"synthetic-credential"


@pytest.mark.platforms("posix")
def test_posix_creation_is_private_under_permissive_umask(tmp_path):
    original = os.umask(0)
    try:
        path = tmp_path / "credential"
        fd = open_private_file(path)
        try:
            assert stat.S_IMODE(os.fstat(fd).st_mode) == 0o600
        finally:
            os.close(fd)
    finally:
        os.umask(original)


@pytest.mark.platforms("windows")
def test_windows_dacl_is_private_before_writing(tmp_path):
    import msvcrt
    import win32api
    import win32con
    import win32security

    path = tmp_path / "credential"
    fd = open_private_file(path)
    try:
        descriptor = win32security.GetSecurityInfo(msvcrt.get_osfhandle(fd),
            win32security.SE_FILE_OBJECT, win32security.DACL_SECURITY_INFORMATION)
        token = win32security.OpenProcessToken(win32api.GetCurrentProcess(), win32con.TOKEN_QUERY)
        try:
            user = win32security.ConvertSidToStringSid(
                win32security.GetTokenInformation(token, win32security.TokenUser)[0])
        finally:
            token.Close()
        allowed = {user, "S-1-5-18", "S-1-5-32-544"}
        dacl = descriptor.GetSecurityDescriptorDacl()
        assert dacl is not None
        assert descriptor.GetSecurityDescriptorControl()[0] & win32security.SE_DACL_PROTECTED
        assert {win32security.ConvertSidToStringSid(dacl.GetAce(i)[-1])
                for i in range(dacl.GetAceCount())} == allowed
        assert os.fstat(fd).st_size == 0
        os.write(fd, b"synthetic-credential\x00\n\r\n\x1a")
    finally:
        os.close(fd)
    assert path.read_bytes() == b"synthetic-credential\x00\n\r\n\x1a"
