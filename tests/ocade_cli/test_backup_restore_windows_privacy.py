"""Native proof that restored credentials do not inherit a public parent ACL."""
import zipfile

import pytest

from ocade_cli.backup_restore import _extract_member_atomically


@pytest.mark.platforms("windows")
def test_restored_credential_has_a_protected_owner_acl(tmp_path):
    import win32api
    import win32con
    import win32security

    archive = tmp_path / "backup.zip"
    target = tmp_path / "credential.json"
    with zipfile.ZipFile(archive, "w") as stream:
        stream.writestr("credential.json", b"synthetic-credential")
    with zipfile.ZipFile(archive) as stream:
        _extract_member_atomically(stream, "credential.json", target, new_file_mode=0o600)

    descriptor = win32security.GetNamedSecurityInfo(
        str(target), win32security.SE_FILE_OBJECT, win32security.DACL_SECURITY_INFORMATION)
    assert descriptor.GetSecurityDescriptorControl()[0] & win32security.SE_DACL_PROTECTED
    token = win32security.OpenProcessToken(win32api.GetCurrentProcess(), win32con.TOKEN_QUERY)
    try:
        user = win32security.ConvertSidToStringSid(
            win32security.GetTokenInformation(token, win32security.TokenUser)[0])
    finally:
        token.Close()
    dacl = descriptor.GetSecurityDescriptorDacl()
    assert dacl is not None
    assert {win32security.ConvertSidToStringSid(dacl.GetAce(i)[-1])
            for i in range(dacl.GetAceCount())} == {user, "S-1-5-18", "S-1-5-32-544"}
    assert target.read_bytes() == b"synthetic-credential"
