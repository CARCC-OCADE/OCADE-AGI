"""One-click Connect: the Companion pairs without a typed code."""

from __future__ import annotations

import platform

import pytest

from ocade_companion import client, system
from ocade_companion.client import ApiError, Device


def test_claim_from_browser_link_and_bare_claim():
    assert system.claim_from("ocade://connect/?c=abcDEF123_-xyz0000000") == "abcDEF123_-xyz0000000"
    assert system.claim_from("ocade://connect?c=abc") == "abc"
    assert system.claim_from("ocade://other?c=abc") is None
    assert system.claim_from("plainclaim") == "plainclaim"


def test_companion_first_connect_saves_token_only_after_approval(tmp_path, monkeypatch):
    calls, opened, polls = [], [], iter([{"paired": False}, {"paired": True}])

    def fake_call(route, body, token=""):
        calls.append((route, token))
        if route == "link-start":
            return {"token": "ocd_secret", "claim": "claim123"}
        return next(polls)

    monkeypatch.setattr(client, "call", fake_call)
    device = Device(tmp_path / "device.json")
    assert device.connect(opened.append, wait=lambda _s: None)
    assert opened == ["https://ocade.in/app#/connect/claim123"]
    assert device.token == "ocd_secret"
    assert [c for c in calls if c[0] == "link-status"] == [("link-status", "ocd_secret")] * 2


def test_expired_link_leaves_device_unpaired(tmp_path, monkeypatch):
    def fake_call(route, body, token=""):
        if route == "link-start":
            return {"token": "ocd_secret", "claim": "c"}
        raise ApiError(410, "link_expired")

    monkeypatch.setattr(client, "call", fake_call)
    device = Device(tmp_path / "device.json")
    assert not device.connect(lambda _url: None, wait=lambda _s: None)
    assert device.token == ""


def test_browser_first_redeem_saves_token(tmp_path, monkeypatch):
    monkeypatch.setattr(client, "call", lambda route, body, token="": {"token": "ocd_new"} if route == "link-redeem" else {})
    device = Device(tmp_path / "device.json")
    device.redeem("claim")
    assert device.token == "ocd_new"


@pytest.mark.skipif(platform.system() != "Linux", reason="Linux desktop entries")
def test_linux_registers_link_handler_and_autostart(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    system.register_link()
    system.register_link()  # idempotent
    mime = (tmp_path / ".config" / "mimeapps.list").read_text()
    assert mime.count("x-scheme-handler/ocade=ocade-companion-link.desktop") == 1
    assert "connect %u" in (tmp_path / ".local/share/applications/ocade-companion-link.desktop").read_text()
    system.set_autostart(True)
    entry = tmp_path / ".config" / "autostart" / "ocade-companion.desktop"
    assert entry.exists()
    system.set_autostart(False)
    assert not entry.exists()
