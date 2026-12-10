"""Tests for the e2e helpers in scripts/ci/e2e-companion. Kept out of ``tests/`` on purpose: the main
companion suite must not depend on the CI scripts. Run with ``pytest apps/companion/tests_e2e``."""

import sys
from pathlib import Path

import keyring
import pytest
from keyring.backend import KeyringBackend

SCRIPTS = Path(__file__).resolve().parents[3] / "scripts" / "ci" / "e2e-companion"
sys.path.insert(0, str(SCRIPTS))


class _MemoryKeyring(KeyringBackend):
    priority = 1

    def __init__(self) -> None:
        self.values: dict[tuple[str, str], str] = {}

    def set_password(self, service_name, username, password):
        self.values[(service_name, username)] = password

    def get_password(self, service_name, username):
        return self.values.get((service_name, username))

    def delete_password(self, service_name, username):
        self.values.pop((service_name, username), None)


@pytest.fixture(autouse=True)
def _isolated(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    monkeypatch.setenv("USERPROFILE", str(tmp_path / "home"))
    monkeypatch.setenv("OCADE_HOME", str(tmp_path / "ocade"))
    previous = keyring.get_keyring()
    keyring.set_keyring(_MemoryKeyring())
    yield tmp_path
    keyring.set_keyring(previous)
