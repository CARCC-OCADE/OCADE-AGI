"""Floating control bar (tkinter). A thin view over ``control_bar``: all decisions live there.

Skipped quietly when there is no display or no usable Tk. tkinter is imported inside the function, the
same way pystray is in ``tray.py``, so importing this module never touches a display.

Layout, top to bottom: the status line, the primary action (large), the secondary actions (small),
STOP (red, always on the right), and the two run-mode selections. Widgets are rebuilt only when the
view changes, so keyboard focus survives the one-second refresh.
"""

import os
import sys
from typing import TYPE_CHECKING

from companion.control_bar import BarState, BarView, action_for_key

if TYPE_CHECKING:
    from companion.controller import Companion

REFRESH_MS = 1000
STOP_COLOUR = "#c62828"
STOP_ACTIVE_COLOUR = "#8e0000"
PRIMARY_WIDTH = 22  # characters: wide enough for the longest primary label, so the window never jumps


def display_available() -> bool:
    if sys.platform.startswith("linux"):
        return bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))
    return True


def run_floating_bar(companion: "Companion") -> bool:
    """Show the bar and block until its window closes. Returns False (without showing anything) when Tk is unusable."""
    if not display_available():
        return False
    try:
        import tkinter as tk
    except ImportError:  # no tkinter, or its Tcl/Tk libraries are missing from this build
        return False

    try:
        root = tk.Tk()
    except tk.TclError:
        return False

    state = BarState(companion)
    root.title("OCADE")
    root.attributes("-topmost", True)
    root.resizable(False, False)
    status_label = tk.Label(root, anchor="w", padx=12, pady=6, font=("TkDefaultFont", 11, "bold"))
    status_label.pack(fill=tk.X)
    hint_label = tk.Label(root, anchor="w", padx=12, font=("TkDefaultFont", 10))
    hint_label.pack(fill=tk.X)
    actions = tk.Frame(root, padx=8, pady=8)
    actions.pack(fill=tk.X)
    modes = tk.Frame(root, padx=8, pady=8)
    modes.pack(fill=tk.X)
    delegation_var = tk.StringVar(root)
    presence_var = tk.StringVar(root)
    drawn: list[BarView | None] = [None]

    def act(action) -> None:
        state.invoke(action)
        redraw(force=True)

    def redraw(force: bool = False) -> None:
        view = state.view()
        if view == drawn[0] and not force:
            return
        drawn[0] = view
        status_label.config(text=view.status)
        hint_label.config(text=view.primary.hint)
        _rebuild_actions(tk, actions, view, act)
        _rebuild_modes(tk, modes, view, act, delegation_var, presence_var)

    def on_key(event) -> None:
        action = action_for_key(event.keysym)
        if action is not None:
            act(action)

    def tick() -> None:
        if companion.closed:
            root.destroy()
            return
        redraw()
        root.after(REFRESH_MS, tick)

    def on_close() -> None:
        companion.quit()
        root.destroy()

    root.bind("<Key>", on_key)
    root.protocol("WM_DELETE_WINDOW", on_close)
    redraw()
    tick()
    root.mainloop()
    return True


def _rebuild_actions(tk, frame, view: BarView, act) -> None:
    for child in frame.winfo_children():
        child.destroy()
    primary = tk.Button(
        frame, text=view.primary.label, width=PRIMARY_WIDTH, font=("TkDefaultFont", 14, "bold"),
        pady=10, command=lambda: act(view.primary.action))
    primary.pack(side=tk.LEFT, padx=(0, 8))
    primary.focus_set()
    for control in view.secondary:
        tk.Button(
            frame, text=control.label, font=("TkDefaultFont", 11), pady=6,
            command=lambda a=control.action: act(a)).pack(side=tk.LEFT, padx=(0, 6))
    tk.Button(
        frame, text=view.stop.label, width=8, font=("TkDefaultFont", 14, "bold"), pady=10,
        bg=STOP_COLOUR, fg="white", activebackground=STOP_ACTIVE_COLOUR, activeforeground="white",
        command=lambda: act(view.stop.action)).pack(side=tk.RIGHT)


def _rebuild_modes(tk, frame, view: BarView, act, delegation_var, presence_var) -> None:
    for child in frame.winfo_children():
        child.destroy()
    _segment_row(tk, frame, view.delegation, delegation_var, act)
    _segment_row(tk, frame, view.presence, presence_var, act)


def _segment_row(tk, frame, segments, variable, act) -> None:
    selected = next((s.control.action.value for s in segments if s.selected), "")
    variable.set(selected)
    row = tk.Frame(frame)
    row.pack(side=tk.LEFT, padx=(0, 12))
    for segment in segments:
        tk.Radiobutton(
            row, text=segment.control.label, value=segment.control.action.value, variable=variable,
            indicatoron=0, font=("TkDefaultFont", 10), padx=8, pady=4,
            command=lambda a=segment.control.action: act(a)).pack(side=tk.LEFT)
