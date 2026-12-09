"""Tray icon (pystray + Pillow). Every menu entry calls one controller method.

pystray and Pillow are imported inside the functions: importing this module never touches a display,
so the rest of the package stays importable on a headless machine or in CI.
"""

import importlib.util
import os
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from companion.controller import CompanionStatus, status_text
from companion.tray_mode import TrayMode, TrayVisibility

if TYPE_CHECKING:
    from companion.controller import Companion

TRAY_NAME = "ocade-companion"
REFRESH_SECONDS = 2.0
_COLOURS = {"running": "#2e7d32", "paused": "#f9a825", "stopped": "#c62828", "kill": "#6a1b9a"}


def _always(_status: CompanionStatus) -> bool:
    return True


@dataclass(frozen=True)
class MenuEntry:
    label: str
    action: Callable[[], object]
    enabled: Callable[[CompanionStatus], bool] = _always
    checked: Callable[[CompanionStatus], bool] | None = None


def icon_colour(status: CompanionStatus) -> str:
    if status.kill_switch:
        return _COLOURS["kill"]
    if status.halted:
        return _COLOURS["stopped"]
    if status.paused:
        return _COLOURS["paused"]
    return _COLOURS["running"]


def make_icon_image(colour: str):  # -> PIL.Image.Image; typed loosely so the import stays lazy
    from PIL import Image, ImageDraw

    image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    ImageDraw.Draw(image).ellipse((6, 6, 58, 58), fill=colour)
    return image


def _can_resume(status: CompanionStatus) -> bool:
    """Resume clears both pause and STOP's halt, so it is live whenever either is set."""
    return status.paused or status.halted


def tray_available() -> bool:
    """True when pystray and Pillow import and a display exists (Linux needs DISPLAY or WAYLAND_DISPLAY)."""
    if sys.platform.startswith("linux") and not _has_linux_display():
        return False
    return all(importlib.util.find_spec(name) is not None for name in ("pystray", "PIL"))


def _has_linux_display() -> bool:
    return bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))


def run_tray(companion: "Companion") -> None:
    """Show the tray and block until Quit. Must run on the main thread (macOS requires it)."""
    import pystray

    def label(_item) -> str:
        return status_text(companion.snapshot())

    def item(entry: MenuEntry):
        return pystray.MenuItem(
            entry.label,
            lambda _icon, _item: entry.action(),
            enabled=lambda _item: entry.enabled(companion.snapshot()),
            checked=(lambda _item: entry.checked(companion.snapshot())) if entry.checked else None,
        )

    def quit_app(icon, _item) -> None:
        companion.quit()
        icon.stop()

    menu = pystray.Menu(
        pystray.MenuItem(label, None, enabled=False),
        *[item(entry) for entry in menu_entries(companion)],
        pystray.MenuItem("Quit", quit_app),
    )
    icon = pystray.Icon(TRAY_NAME, icon=make_icon_image(_COLOURS["running"]), title="OCADE", menu=menu)

    def setup(tray_icon) -> None:
        tray_icon.visible = True
        # health: allow HX012 -- standalone companion: there is no profile scope to carry into this thread
        threading.Thread(target=_refresh, args=(tray_icon, companion), daemon=True).start()

    icon.run(setup=setup)


def menu_entries(companion: "Companion") -> tuple[MenuEntry, ...]:
    """Every tray action with its enabled and checked rules. Each action calls one controller method."""
    return (
        MenuEntry("Pause", companion.pause, enabled=lambda s: not s.paused),
        MenuEntry("Resume", companion.resume, enabled=_can_resume),
        MenuEntry("STOP", companion.stop),
        MenuEntry("Take Over", companion.take_over_active, enabled=lambda s: bool(s.active_tasks)),
        MenuEntry("Kill switch", companion.engage_kill_switch, enabled=lambda s: not s.kill_switch),
        MenuEntry("Release kill switch", companion.release_kill_switch, enabled=lambda s: s.kill_switch),
        MenuEntry("Keep tray visible", companion.toggle_tray_mode,
                  checked=lambda _s: companion.tray_mode is TrayMode.ALWAYS_ON),
        MenuEntry("Open website", companion.open_website, enabled=lambda _s: companion.website_configured),
    )


def refresh_once(tray_icon, companion: "Companion", visibility: TrayVisibility) -> None:
    """One refresh: visibility from the post-task mode, then the icon colour and the menu labels."""
    status = companion.snapshot()
    tray_icon.visible = visibility.update(
        mode=companion.tray_mode, active_tasks=len(status.active_tasks), finished_tasks=status.finished_tasks)
    tray_icon.icon = make_icon_image(icon_colour(status))
    tray_icon.update_menu()


def _refresh(tray_icon, companion: "Companion") -> None:
    """Keeps the icon and menu current; stops once the companion has quit."""
    visibility = TrayVisibility()
    while not companion.closed:
        time.sleep(REFRESH_SECONDS)
        refresh_once(tray_icon, companion, visibility)
