"""Behaviour of the desktop actions that do not need a screen."""

from __future__ import annotations

import pytest

from ocade_companion import agent, screen, tools


def test_unknown_action_is_reported_not_raised():
    assert tools.run("fly", {}) == (False, "unknown action fly")


def test_open_folder_refuses_missing_folder(tmp_path, monkeypatch):
    monkeypatch.setattr(tools.Path, "home", lambda: tmp_path)
    ok, output = tools.run("open_folder", {"path": "NoSuchFolder"})
    assert not ok and "FileNotFoundError" in output


def test_open_folder_resolves_home_relative_names(tmp_path, monkeypatch):
    (tmp_path / "Downloads").mkdir()
    opened = []
    monkeypatch.setattr(tools.Path, "home", lambda: tmp_path)
    monkeypatch.setattr(tools.subprocess, "Popen", lambda args: opened.append(args))
    monkeypatch.setattr(tools, "SYSTEM", "Linux")
    monkeypatch.setattr(tools, "_settle", lambda before, limit=4.0: None)
    ok, _ = tools.run("open_folder", {"path": "Downloads"})
    assert ok and opened == [["xdg-open", str(tmp_path / "Downloads")]]


def test_click_needs_an_index_or_a_point():
    ok, output = tools.run("click", {})
    assert not ok and "index" in output


def test_click_by_unknown_index_asks_for_a_fresh_read():
    screen._last[:] = []
    ok, output = tools.run("click", {"index": 4})
    assert not ok and "read_screen" in output


def test_click_by_index_uses_the_element_centre(monkeypatch):
    screen._last[:] = [screen.Item(0, "Edit", "Search", 300, 40)]
    clicks = []

    class Gui:
        def click(self, x, y, clicks=1, button="left"):
            assert (clicks, button) == (1, "left")
            clicks_.append((x, y))

    clicks_ = clicks
    monkeypatch.setattr(tools, "_gui", Gui)
    assert tools.run("click", {"index": 0.0})[0]
    assert clicks == [(300, 40)]


@pytest.mark.parametrize(("name", "args", "line"), [
    ("launch_app", {"name": "File Explorer"}, "Opening File Explorer"),
    ("press_keys", {"keys": ["alt", "up"]}, "Pressing alt+up"),
    ("type_text", {"text": "secret"}, "Typing"),
    ("mystery", {}, "Working"),
    ("open_folder", {}, "Opening"),
])
def test_status_line_for_each_step(name, args, line):
    assert agent.describe(name, args) == line
