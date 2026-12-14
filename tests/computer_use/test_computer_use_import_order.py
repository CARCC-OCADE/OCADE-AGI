"""Every computer_use module must import cleanly as the FIRST import of a fresh interpreter.

The package has a tangle of sibling modules (permissions -> cua_backend -> cua_backend_daemon). A module-level
``from X import NAME`` that closes a loop only crashes when the loop is entered from a particular side, so the
suite's shared-process imports can hide it. Each case below starts a new interpreter and imports one module first.
"""

import subprocess
import sys

import pytest

_MODULES = [
    "tools.computer_use",
    "tools.computer_use.backend",
    "tools.computer_use.cua_backend_driver",
    "tools.computer_use.cua_backend_parse",
    "tools.computer_use.cua_backend_daemon",
    "tools.computer_use.cua_backend_session",
    "tools.computer_use.cua_backend_capture",
    "tools.computer_use.cua_backend_input",
    "tools.computer_use.cua_backend",
    "tools.computer_use.permissions",
    "tools.computer_use.doctor",
    "tools.computer_use.schema",
    "tools.computer_use.tool",
]


@pytest.mark.parametrize("module", _MODULES)
def test_module_imports_first_in_fresh_interpreter(module):
    proc = subprocess.run(
        [sys.executable, "-c", f"import {module}"],
        capture_output=True,
        check=False,
        text=True,
        timeout=120,
    )
    assert proc.returncode == 0, proc.stderr[-2000:]


def test_permissions_bundle_id_is_the_identity_the_daemon_checks():
    """The TCC hint names the same bundle id the embedded daemon verifies CuaDriver.app against."""
    proc = subprocess.run(
        [
            sys.executable,
            "-c",
            "from tools.computer_use.permissions import stale_tcc_grant_hint;"
            "from tools.computer_use.cua_backend_driver import CUA_DRIVER_BUNDLE_ID;"
            "print(stale_tcc_grant_hint('accessibility'));print(CUA_DRIVER_BUNDLE_ID)",
        ],
        capture_output=True,
        check=False,
        text=True,
        timeout=120,
    )
    assert proc.returncode == 0, proc.stderr[-2000:]
    hint, bundle_id = proc.stdout.strip().splitlines()[-2:]
    assert bundle_id == "com.trycua.driver"
    assert f"tccutil reset Accessibility {bundle_id}" in hint
