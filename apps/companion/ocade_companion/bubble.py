"""The floating bubble: a small always-on-top dot. Click it for a mini composer that sends a task to this
computer; it shows the live status line while OCADE works. In Swarm mode it also animates one coloured
cursor per agent, gliding to the control that agent works on and rippling as it acts (see cursors.py).

It runs in its own process (Tk wants its own main thread; the tray has pystray's). While the person types
here, OCADE's screen actions wait (tools.TYPING_PAUSE), so a task never types into the message."""

from __future__ import annotations

import json
import time

from . import cursors as motion
from .client import ApiError, Device, call, config_dir

ACCENT = "#2a4bd7"
INK, PANEL, MUTED = "#eef2ff", "#0e1526", "#8b97b5"


def touch_typing() -> None:
    (config_dir() / "typing").touch()


def submit(goal: str, team: bool, device: Device | None = None) -> str:
    token = (device or Device()).token
    if not token:
        return "Connect this computer first (tray menu)."
    try:
        call("submit", {"goal": goal, "team": team}, token)
    except ApiError as error:
        return f"Could not send ({error.code})"
    return "Sent. OCADE is on it."


FRAME_MS = 16  # about 60 frames a second
KEY = "#010203"  # the overlay colour Windows makes see-through
PAD = 34  # room around the arrow tip for the click ring


def _click_through(window) -> None:
    """Windows: the overlay ignores the mouse and never takes focus, so the person's clicks pass straight
    through to the app beneath, and the cursor windows stay out of Alt+Tab."""
    import ctypes

    user32 = ctypes.windll.user32
    hwnd = user32.GetParent(window.winfo_id()) or window.winfo_id()
    # WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
    user32.SetWindowLongW(hwnd, -20, user32.GetWindowLongW(hwnd, -20) | 0x80000 | 0x20 | 0x80 | 0x8000000)


class Cursors:
    """One small borderless window per Swarm agent, holding its coloured arrow, click ring and label. Each
    frame the window moves along its agent's glide, so ten cursors move smoothly and independently."""

    def __init__(self, root) -> None:
        self.root, self.glides, self.windows = root, {}, {}

    def read(self, home: tuple[int, int]) -> None:
        try:
            marks = json.loads((config_dir() / "swarm.json").read_text())
        except (OSError, ValueError):
            marks = {}
        self.glides = motion.step(self.glides, marks if isinstance(marks, dict) else {}, home,
                                  time.monotonic(), time.time())
        for role in [r for r in self.windows if r not in self.glides]:
            self.windows.pop(role)[0].destroy()

    def _window(self, role: str):
        if role not in self.windows:
            import tkinter as tk

            window = tk.Toplevel(self.root)
            window.overrideredirect(True)
            window.attributes("-topmost", True)
            canvas = tk.Canvas(window, width=PAD + 190, height=PAD + 44, highlightthickness=0, bd=0)
            canvas.pack()
            system = window.tk.call("tk", "windowingsystem")
            if system == "win32":
                window.configure(bg=KEY)
                canvas.configure(bg=KEY)
                window.attributes("-transparentcolor", KEY)
                window.update_idletasks()
                _click_through(window)
            elif system == "aqua":
                window.attributes("-transparent", True)
                window.configure(bg="systemTransparent")
                canvas.configure(bg="systemTransparent")
            self.windows[role] = (window, canvas)
            canvas.flat = system not in ("win32", "aqua")  # X11 has no see-through windows: draw a compact chip
        return self.windows[role]

    def frame(self) -> None:
        now = time.monotonic()
        for role, glide in self.glides.items():
            window, canvas = self._window(role)
            x, y = glide.position(now)
            canvas.delete("all")
            text = motion.label(role, glide.action)
            if canvas.flat:  # the tag itself is the cursor: an arrow and the label on the agent's colour
                window.geometry(f"+{int(x) - 2}+{int(y) - 2}")
                canvas.configure(bg=glide.colour, width=26 + int(6.2 * len(text)), height=22)
                canvas.create_polygon(motion.arrow(4, 3, 0.8), fill="white", outline="#111827", width=1)
                canvas.create_text(20, 11, text=text, anchor="w", fill=motion.ink(glide.colour), font=("Segoe UI", 8, "bold"))
                continue
            window.geometry(f"+{int(x) - PAD}+{int(y) - PAD}")
            ring = glide.ripple(now)
            if ring:
                radius, strength = ring
                canvas.create_oval(PAD - radius, PAD - radius, PAD + radius, PAD + radius, outline=glide.colour,
                                   width=max(1, round(3 * strength)))
            canvas.create_polygon(motion.arrow(PAD, PAD), fill=glide.colour, outline="white", width=1.5)
            width = PAD + 30 + int(6.2 * len(text))  # the window fits its label, so nothing is cut off
            if int(canvas.cget("width")) != width:
                canvas.configure(width=width)
            canvas.create_rectangle(PAD + 14, PAD + 20, PAD + 22 + 6.2 * len(text), PAD + 38, fill=glide.colour,
                                    outline="")
            canvas.create_text(PAD + 18, PAD + 29, text=text, anchor="w", fill=motion.ink(glide.colour), font=("Segoe UI", 8, "bold"))
        self.root.after(FRAME_MS, self.frame)


def main() -> None:
    import tkinter as tk

    root = tk.Tk()
    root.overrideredirect(True)
    root.attributes("-topmost", True)
    root.configure(bg=PANEL)
    width, height = root.winfo_screenwidth(), root.winfo_screenheight()
    state = {"open": False, "drag": None}

    dot = tk.Canvas(root, width=52, height=52, bg=PANEL, highlightthickness=0, cursor="hand2")
    dot.create_oval(4, 4, 48, 48, fill=ACCENT, outline="")
    dot.create_text(26, 26, text="O", fill="white", font=("Segoe UI", 15, "bold"))
    panel = tk.Frame(root, bg=PANEL, padx=12, pady=10)
    status = tk.Label(panel, text="Ask OCADE to do something on this computer", fg=MUTED, bg=PANEL, anchor="w", font=("Segoe UI", 9))
    entry = tk.Text(panel, height=3, width=38, wrap="word", bg="#121b30", fg=INK, insertbackground=ACCENT,
                    relief="flat", font=("Segoe UI", 10), padx=8, pady=6)
    team = tk.BooleanVar(value=False)
    row = tk.Frame(panel, bg=PANEL)
    tk.Checkbutton(row, text="Team of agents", variable=team, bg=PANEL, fg=MUTED, selectcolor=PANEL,
                   activebackground=PANEL, activeforeground=INK, font=("Segoe UI", 9)).pack(side="left")
    send = tk.Button(row, text="Send", bg=ACCENT, fg="white", relief="flat", padx=14, font=("Segoe UI", 9, "bold"))
    send.pack(side="right")
    status.pack(fill="x")
    entry.pack(fill="both", pady=(6, 6))
    row.pack(fill="x")

    def place(w: int, h: int) -> None:
        x = root.winfo_x() if root.winfo_ismapped() else width - w - 24
        y = root.winfo_y() if root.winfo_ismapped() else height - h - 72
        root.geometry(f"{w}x{h}+{min(x, width - w)}+{min(y, height - h)}")

    def toggle(_=None) -> None:
        state["open"] = not state["open"]
        if state["open"]:
            dot.pack_forget()
            panel.pack(fill="both")
            place(340, 150)
            entry.focus_force()
        else:
            panel.pack_forget()
            dot.pack()
            place(52, 52)

    def go(_=None) -> str:
        goal = entry.get("1.0", "end").strip()
        if goal:
            status.config(text=submit(goal, team.get()), fg=INK)
            entry.delete("1.0", "end")
        return "break"

    send.config(command=go)
    entry.bind("<Return>", lambda e: None if e.state & 1 else go())  # Shift+Enter adds a line
    entry.bind("<Key>", lambda _e: touch_typing())
    entry.bind("<Escape>", toggle)

    def press(e) -> None:
        state["drag"] = (e.x_root - root.winfo_x(), e.y_root - root.winfo_y(), e.x_root, e.y_root)

    def move(e) -> None:
        dx, dy, *_ = state["drag"]
        root.geometry(f"+{e.x_root - dx}+{e.y_root - dy}")

    def release(e) -> None:
        _, _, x0, y0 = state["drag"]
        if abs(e.x_root - x0) + abs(e.y_root - y0) < 4:
            toggle()

    dot.bind("<ButtonPress-1>", press)
    dot.bind("<B1-Motion>", move)
    dot.bind("<ButtonRelease-1>", release)

    cursors = Cursors(root)

    def tick() -> None:
        try:
            line = (config_dir() / "status.txt").read_text(encoding="utf-8").strip()
            if line and state["open"] and not entry.get("1.0", "end").strip():
                status.config(text=line[:60], fg=INK)
        except OSError:
            pass
        cursors.read((root.winfo_x(), root.winfo_y()))
        root.after(100, tick)

    place(52, 52)
    dot.pack()
    tick()
    cursors.frame()
    root.mainloop()
