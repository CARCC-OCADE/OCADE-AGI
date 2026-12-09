"""Tray icon (pystray + Pillow). Every menu entry calls one controller method.

pystray and Pillow are imported inside the functions: importing this module never touches a display,
so the rest of the package stays importable on a headless machine or in CI.
"""

import importlib.util
import os
import sys
import threading
import time
from typing import TYPE_CHECKING

from companion.controller import CompanionStatus, status_text

if TYPE_CHECKING:
    from companion.controller import Companion

TRAY_NAME = "ocade-companion"
REFRESH_SECONDS = 2.0
_COLOURS = {"running": "#2e7d32", "paused": "#f9a825", "stopped": "#c62828", "kill": "#6a1b9a"}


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

    def quit_app(icon, _item) -> None:
        companion.quit()
        icon.stop()

    menu = pystray.Menu(
        pystray.MenuItem(label, None, enabled=False),
        pystray.MenuItem(
            "Pause",
            lambda _icon, _item: companion.pause(),
            enabled=lambda _item: not companion.snapshot().paused,
        ),
        pystray.MenuItem(
            "Resume",
            lambda _icon, _item: companion.resume(),
            enabled=lambda _item: _can_resume(companion.snapshot()),
        ),
        pystray.MenuItem("STOP", lambda _icon, _item: companion.stop()),
        pystray.MenuItem(
            "Take Over",
            lambda _icon, _item: companion.take_over_active(),
            enabled=lambda _item: bool(companion.snapshot().active_tasks),
        ),
        pystray.MenuItem(
            "Open website",
            lambda _icon, _item: companion.open_website(),
            enabled=lambda _item: companion.website_configured,
        ),
        pystray.MenuItem("Quit", quit_app),
    )
    icon = pystray.Icon(TRAY_NAME, icon=make_icon_image(_COLOURS["running"]), title="OCADE", menu=menu)

    def setup(tray_icon) -> None:
        tray_icon.visible = True
        # health: allow HX012 -- standalone companion: there is no profile scope to carry into this thread
        threading.Thread(target=_refresh, args=(tray_icon, companion), daemon=True).start()

    icon.run(setup=setup)


def _refresh(tray_icon, companion: "Companion") -> None:
    """Keeps the icon colour and menu labels current; stops once the companion has quit."""
    while not companion.closed:
        time.sleep(REFRESH_SECONDS)
        tray_icon.icon = make_icon_image(icon_colour(companion.snapshot()))
        tray_icon.update_menu()
