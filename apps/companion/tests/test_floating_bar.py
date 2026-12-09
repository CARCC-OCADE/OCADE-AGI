"""The floating bar is skipped quietly when there is no display or no usable Tk.

These run headless: they check that the bar declines before it builds anything. The rendering itself
was smoke-tested under Xvfb (see docs/companion-ux.md, "Verification").
"""

import sys

import pytest

from companion import floating_bar


class NoCompanion:
    """Never reached: the bar must decline before it asks the companion for anything."""

    def __getattr__(self, name):
        raise AssertionError(f"the bar touched the companion ({name}) without a display")


@pytest.fixture
def no_display(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DISPLAY", raising=False)
    monkeypatch.delenv("WAYLAND_DISPLAY", raising=False)


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="the display check is Linux-specific")
def test_without_a_display_the_bar_is_skipped(no_display):
    assert floating_bar.display_available() is False
    assert floating_bar.run_floating_bar(NoCompanion()) is False


def test_without_tkinter_the_bar_is_skipped(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DISPLAY", ":99")
    monkeypatch.setitem(sys.modules, "tkinter", None)  # a None entry makes the import raise ImportError

    assert floating_bar.run_floating_bar(NoCompanion()) is False
