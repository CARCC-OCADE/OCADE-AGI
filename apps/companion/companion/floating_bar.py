"""Optional floating status bar (tkinter). Skipped quietly when there is no display or no Tk.

tkinter is imported inside the function for the same reason as pystray in ``tray.py``.
"""

import os
import sys
from typing import TYPE_CHECKING

from companion.controller import status_text

if TYPE_CHECKING:
    from companion.controller import Companion

REFRESH_MS = 1000


def display_available() -> bool:
    if sys.platform.startswith("linux"):
        return bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))
    return True


def run_floating_bar(companion: "Companion") -> bool:
    """Show the bar and block until Quit. Returns False (without showing anything) when Tk is unusable."""
    if not display_available():
        return False
    import tkinter as tk

    try:
        root = tk.Tk()
    except tk.TclError:
        return False
    root.title("OCADE")
    root.attributes("-topmost", True)
    root.resizable(False, False)
    label = tk.Label(root, padx=8, pady=4)
    label.pack(side=tk.LEFT)
    pause_button = tk.Button(root, text="Pause", command=lambda: (companion.pause(), _redraw()))
    pause_button.pack(side=tk.LEFT)
    resume_button = tk.Button(root, text="Resume", command=lambda: (companion.resume(), _redraw()))
    resume_button.pack(side=tk.LEFT)
    tk.Button(root, text="STOP", command=lambda: (companion.stop(), _redraw())).pack(side=tk.LEFT)
    tk.Button(root, text="Quit", command=lambda: _quit()).pack(side=tk.LEFT)

    def _redraw() -> None:
        snap = companion.snapshot()
        label.config(text=status_text(snap))
        pause_button.config(state=tk.DISABLED if snap.paused else tk.NORMAL)
        resume_button.config(state=tk.NORMAL if (snap.paused or snap.halted) else tk.DISABLED)

    def _tick() -> None:
        if companion.closed:
            root.destroy()
            return
        _redraw()
        root.after(REFRESH_MS, _tick)

    def _quit() -> None:
        companion.quit()
        root.destroy()

    root.protocol("WM_DELETE_WINDOW", _quit)
    _tick()
    root.mainloop()
    return True
