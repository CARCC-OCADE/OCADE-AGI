"""Is the person using this window right now? OCADE's own work goes through controls by name and never needs their
mouse or focus, but two hands in one window still get in each other's way: that step waits, others carry on."""

from __future__ import annotations

import platform
import subprocess
import time

from . import stop

QUIET = 2.5  # seconds without a key or mouse move before the window counts as free
PATIENCE = 20.0  # how long a step waits before the planner is told to do something else first
_ours = {"at": 0.0}


def acted() -> None:
    """OCADE itself just used the real mouse or keyboard; that input is not the person's."""
    _ours["at"] = time.monotonic()


def idle_seconds() -> float:
    """Seconds since the last real input. A system that cannot say counts as idle."""
    system = platform.system()
    if system == "Windows":
        import ctypes

        class LastInput(ctypes.Structure):
            _fields_ = [("cbSize", ctypes.c_uint), ("dwTime", ctypes.c_uint)]

        info = LastInput(ctypes.sizeof(LastInput), 0)
        if not ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info)):
            return 1e9
        idle = ((ctypes.windll.kernel32.GetTickCount() - info.dwTime) & 0xFFFFFFFF) / 1000
    elif system == "Darwin":
        out = subprocess.run(["ioreg", "-c", "IOHIDSystem", "-r", "-k", "HIDIdleTime"], capture_output=True, text=True, check=False, timeout=3).stdout
        ticks = [line.rsplit("=", 1)[1].strip() for line in out.splitlines() if '"HIDIdleTime"' in line]
        idle = int(ticks[0]) / 1e9 if ticks and ticks[0].isdigit() else 1e9
    else:
        idle = _x11_idle()
    ours = time.monotonic() - _ours["at"]
    return 1e9 if abs(ours - idle) < 0.4 else idle


def _x11_idle() -> float:
    import shutil

    if not shutil.which("xprintidle"):
        return 1e9
    out = subprocess.run(["xprintidle"], capture_output=True, text=True, check=False, timeout=3).stdout.strip()
    return int(out) / 1000 if out.isdigit() else 1e9


def person_in(window: str, foreground: str) -> bool:
    """True while the person works in the window an action is about to touch."""
    if not window or not foreground:
        return False
    a, b = window.lower(), foreground.lower()
    return (a in b or b in a) and idle_seconds() < QUIET


def wait_free(window: str, foreground, patience: float = PATIENCE) -> bool:
    """Waits until the window is free. False when the person is still in it: do another part first."""
    end = time.monotonic() + patience
    while person_in(window, foreground()):
        if time.monotonic() > end:
            return False
        stop.sleep(0.25)
    return True
