"""Desktop-entry no-op contracts on actual non-Linux hosts."""
import pytest

from ocade_cli import linux_desktop_entry as lde
from tests.ocade_cli.test_linux_desktop_entry import _make_project


@pytest.mark.platforms("macos")
def test_install_is_a_noop_on_macos(tmp_path):
    """Faking darwin only renamed the host — the real macOS runner is the
    only place the `sys.platform` guard is exercised against a real host."""
    assert lde.install_desktop_entry(_make_project(tmp_path)) is None


@pytest.mark.platforms("windows")
def test_install_is_a_noop_on_windows(tmp_path):
    """As above for Windows: a fake left POSIX paths and a POSIX XDG layout
    in place, so the no-op was never proven against a real one."""
    assert lde.install_desktop_entry(_make_project(tmp_path)) is None
