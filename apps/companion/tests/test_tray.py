"""Tray menu table: every entry calls one controller method, and its enabled rule follows the status.

The menu is built from ``menu_entries`` without importing pystray, so these run on a headless machine.
"""

import httpx

from companion.config import CompanionConfig
from companion.controller import build_companion
from companion.token_store import ENGINE_KEY_ACCOUNT, TokenStore
from companion.tray import menu_entries
from support import ENGINE_KEY, FakeEngine, MemoryKeyring


class _Proc:
    def poll(self):
        return None

    def terminate(self):
        pass

    def kill(self):
        pass

    def wait(self, timeout=None):
        return 0


def _companion(state_dir, **config):
    backend = MemoryKeyring()
    TokenStore(state_dir, backend).save(ENGINE_KEY_ACCOUNT, ENGINE_KEY)
    return build_companion(
        CompanionConfig(**config), directory=state_dir, keyring_backend=backend,
        transport=httpx.MockTransport(FakeEngine().handler), spawn=lambda argv: _Proc(),
        opener=lambda url: True, health_interval=0.01)


def _entry(companion, label):
    return next(entry for entry in menu_entries(companion) if entry.label == label)


def test_kill_switch_entry_engages_the_switch_and_release_undoes_it(state_dir):
    companion = _companion(state_dir)
    kill, release = _entry(companion, "Kill switch"), _entry(companion, "Release kill switch")

    assert kill.enabled(companion.snapshot()) is True
    assert release.enabled(companion.snapshot()) is False

    kill.action()

    assert companion.snapshot().kill_switch
    assert kill.enabled(companion.snapshot()) is False
    assert release.enabled(companion.snapshot()) is True

    release.action()

    assert not companion.snapshot().kill_switch
