"""Shared fixtures. Every test runs against a temporary HOME and OCADE home, with an in-memory keyring.

Nothing here may reach the real ``~/.ocade`` or the desktop keyring: the autouse fixture pins
HOME, USERPROFILE and OCADE_HOME under pytest's tmp_path and installs ``MemoryKeyring`` as the
process keyring, then checks that the companion directory really is under tmp_path.
"""

import logging
from collections.abc import Iterator
from pathlib import Path

import keyring
import pytest

from companion.home import companion_dir
from fake_cloud import FakeCloud, serve_cloud
from support import MemoryKeyring


@pytest.fixture(autouse=True)
def _isolated_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    home = tmp_path / "home"
    home.mkdir()
    ocade = tmp_path / "ocade"
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    monkeypatch.setenv("OCADE_HOME", str(ocade))
    previous = keyring.get_keyring()
    keyring.set_keyring(MemoryKeyring())
    try:
        assert str(companion_dir()).startswith(str(tmp_path))
        yield tmp_path
    finally:
        keyring.set_keyring(previous)


@pytest.fixture
def cloud() -> Iterator[FakeCloud]:
    """A running fake cloud on 127.0.0.1 with a clock the test can read."""
    with serve_cloud() as state:
        yield state


@pytest.fixture
def state_dir(tmp_path: Path) -> Path:
    """The companion directory for this test (under the isolated OCADE home)."""
    return companion_dir()


@pytest.fixture
def debug_logs(caplog: pytest.LogCaptureFixture) -> pytest.LogCaptureFixture:
    """Capture DEBUG from every logger, including httpx's transport logs."""
    caplog.set_level(logging.DEBUG)
    for name in ("httpx", "httpcore", "ocade.companion"):
        logging.getLogger(name).setLevel(logging.DEBUG)
    return caplog
