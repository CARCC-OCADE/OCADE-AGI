"""Canonical temporary-script cleanup approval contracts."""
import os
import shlex
from unittest.mock import patch as mock_patch

import pytest

from approval.detection import patterns as approval_detection
from approval.gate import detect_dangerous_command


class TestVerificationCleanup:
    @pytest.mark.platforms("linux")
    def test_nonrecursive_verification_artifact_cleanup_is_not_dangerous(self):
        with mock_patch("tempfile.gettempdir", return_value="/tmp"):
            for prefix in ("ocade-verify-", "ocade-ad-hoc-"):
                assert detect_dangerous_command(f"rm -f /tmp/{prefix}example.py") == (
                    False,
                    None,
                    None,
                )


    @pytest.mark.require_symlinks
    def test_symlinked_temp_dir_only_exempts_canonical_target(self, tmp_path):
        real_temp = tmp_path / "real-temp"
        real_temp.mkdir()
        linked_temp = tmp_path / "linked-temp"
        linked_temp.symlink_to(real_temp, target_is_directory=True)
        basename = "ocade-verify-example.py"

        with mock_patch("tempfile.gettempdir", return_value=str(linked_temp)):
            linked_command = f"rm -f {shlex.quote(str(linked_temp / basename))}"
            real_command = f"rm -f {shlex.quote(str(real_temp / basename))}"
            assert not approval_detection._is_verification_artifact_cleanup(linked_command)
            assert approval_detection._is_verification_artifact_cleanup(real_command)
            # Windows TEMP is normally below HOME, where a nonrecursive rm is
            # independently benign. POSIX's root-path rule still requires consent.
            if os.name != "nt":
                assert detect_dangerous_command(linked_command)[0] is True
            assert detect_dangerous_command(real_command) == (
                False,
                None,
                None,
            )


    def test_verification_cleanup_exemption_rejects_broader_deletions(self):
        commands = (
            "rm -rf /tmp/ocade-verify-example.py",
            "rm -f /tmp/ocade-verify-example.py /tmp/other.py",
            "rm -f /tmp/nested/../ocade-verify-example.py",
            "rm -f /tmp/a/../../tmp/ocade-verify-example.py",
            "rm -f /var/tmp/ocade-verify-example.py",
            "rm -f /tmp/ocade-verify-*",
            "rm -f /tmp/ocade-verify-$(touch>/tmp/pwned).py",
            "rm -f /tmp/ocade-ad-hoc-`touch>/tmp/pwned`.py",
            "rm -f /tmp/ocade-verify-example.py; touch /tmp/pwned",
        )
        with mock_patch("tempfile.gettempdir", return_value="/tmp"):
            for command in commands:
                is_dangerous, key, desc = detect_dangerous_command(command)
                assert is_dangerous is True, command
                assert key is not None, command
                assert "delete" in desc.lower(), command
