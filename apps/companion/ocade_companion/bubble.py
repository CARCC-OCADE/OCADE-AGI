"""The floating bubble: a small always-on-top dot. Click it for a mini composer that sends a task to this
computer; it shows the live status line while OCADE works. In Swarm mode it also animates one coloured
cursor per agent, gliding to the control that agent works on and rippling as it acts (see cursors.py).

It runs in its own process (Tk wants its own main thread; the tray has pystray's). While the person types
here, OCADE's screen actions wait (tools.TYPING_PAUSE), so a task never types into the message."""

from __future__ import annotations

import ctypes
import json
import time

from . import cursors as motion
from .client import ApiError, Device, call, config_dir
from .panel import send as command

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


def _windows_on_top(app: int, x: int, y: int) -> bool:
    """Windows: whether the app's window is the top-level window at (x, y). Transparent windows (OCADE's own
    click-through cursors) and hidden ones are skipped, so only real app windows count."""
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    user32.ChildWindowFromPointEx.argtypes = [wintypes.HWND, wintypes.POINT, wintypes.UINT]
    user32.ChildWindowFromPointEx.restype = wintypes.HWND
    hit = user32.ChildWindowFromPointEx(user32.GetDesktopWindow(), wintypes.POINT(int(x), int(y)), 0x0001 | 0x0004)
    return bool(hit) and user32.GetAncestor(hit, 2) == user32.GetAncestor(app, 2) and not user32.IsIconic(app)


class _Attributes(ctypes.Structure):
    _fields_ = [("x", ctypes.c_int), ("y", ctypes.c_int), ("width", ctypes.c_int), ("height", ctypes.c_int),
                ("border_width", ctypes.c_int), ("depth", ctypes.c_int), ("visual", ctypes.c_void_p),
                ("root", ctypes.c_ulong), ("klass", ctypes.c_int), ("bit_gravity", ctypes.c_int),
                ("win_gravity", ctypes.c_int), ("backing_store", ctypes.c_int), ("backing_planes", ctypes.c_ulong),
                ("backing_pixel", ctypes.c_ulong), ("save_under", ctypes.c_int), ("colormap", ctypes.c_ulong),
                ("map_installed", ctypes.c_int), ("map_state", ctypes.c_int), ("all_event_masks", ctypes.c_long),
                ("your_event_mask", ctypes.c_long), ("do_not_propagate_mask", ctypes.c_long),
                ("override_redirect", ctypes.c_int), ("screen", ctypes.c_void_p)]


class _Shaper:
    """X11 has no see-through windows, so each cursor window is cut to the exact pixels of its arrow and label
    with the X SHAPE extension: what shows is the cursor, never a box around it. The same connection answers
    which app window is on top at a spot, so a cursor shows only over its own app."""

    class Rect(ctypes.Structure):
        _fields_ = [("x", ctypes.c_short), ("y", ctypes.c_short), ("width", ctypes.c_ushort), ("height", ctypes.c_ushort)]

    def __init__(self) -> None:
        import ctypes.util

        self.x11 = ctypes.cdll.LoadLibrary(ctypes.util.find_library("X11"))
        self.xext = ctypes.cdll.LoadLibrary(ctypes.util.find_library("Xext"))
        self.x11.XOpenDisplay.restype = ctypes.c_void_p
        self.x11.XDefaultRootWindow.restype = ctypes.c_ulong
        # A window can close between listing it and asking about it. Xlib's default answer to that is to end
        # the process, so errors on OCADE's own connection are ignored; others go to the handler Tk set.
        handler = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)
        self.x11.XSetErrorHandler.restype = ctypes.c_void_p
        self.x11.XSetErrorHandler.argtypes = [handler]
        previous = None

        def ignore(display, event):
            if display == self.display.value or previous is None:
                return 0
            return handler(previous)(display, event)

        self._handler = handler(ignore)  # kept alive for as long as Xlib may call it
        previous = self.x11.XSetErrorHandler(self._handler)
        self.display = ctypes.c_void_p(self.x11.XOpenDisplay(None))
        self.done: dict[int, tuple] = {}

    def _tree(self, xid: int) -> tuple[int, int, list[int]]:
        """(root, parent, children bottom to top) of a window."""
        root, parent, children, count = ctypes.c_ulong(), ctypes.c_ulong(), ctypes.POINTER(ctypes.c_ulong)(), ctypes.c_uint()
        self.x11.XQueryTree(self.display, ctypes.c_ulong(xid), ctypes.byref(root), ctypes.byref(parent),
                            ctypes.byref(children), ctypes.byref(count))
        kids = [children[i] for i in range(count.value)]
        if children:
            self.x11.XFree(children)
        return root.value, parent.value, kids

    def _top(self, xid: int) -> int:
        """Tk wraps each toplevel in a window of its own; that wrapper is what sits on the screen."""
        root, parent, _ = self._tree(xid)
        return parent if parent and parent != root else xid

    def screen_window(self, xid: int) -> int:
        """The window directly under the root that holds `xid`: the app's window as the screen stacks it."""
        while True:
            root, parent, _ = self._tree(xid)
            if not parent or parent == root:
                return xid
            xid = parent

    def on_top(self, app: int, x: int, y: int, ours: set[int]) -> bool:
        """Whether the app's window is the topmost one at (x, y), not counting OCADE's own cursor windows."""
        root = self.x11.XDefaultRootWindow(self.display)
        for child in reversed(self._tree(root)[2]):
            if child in ours:
                continue
            attributes = _Attributes()
            if not self.x11.XGetWindowAttributes(self.display, ctypes.c_ulong(child), ctypes.byref(attributes)):
                continue
            if attributes.map_state == 2 and attributes.x <= x < attributes.x + attributes.width \
                    and attributes.y <= y < attributes.y + attributes.height:  # IsViewable
                return child == self.screen_window(app)
        return False

    def apply(self, window, rects: list[tuple[int, int, int, int]]) -> None:
        xid = self._top(window.winfo_id())
        key = tuple(rects)
        if self.done.get(xid) == key:
            return
        array = (self.Rect * len(rects))(*[self.Rect(*r) for r in rects])
        # XShapeCombineRectangles(display, window, ShapeBounding, x, y, rects, n, ShapeSet, Unsorted)
        self.xext.XShapeCombineRectangles(self.display, ctypes.c_ulong(xid), 0, 0, 0, array, len(rects), 0, 0)
        self.x11.XFlush(self.display)
        self.done[xid] = key


class Cursors:
    """One small borderless window per Swarm agent, holding its coloured arrow, click ring and label. Each
    frame the window moves along its agent's glide, so ten cursors move smoothly and independently."""

    def __init__(self, root) -> None:
        self.root, self.glides, self.windows = root, {}, {}
        self.shaper = None
        self.system = root.tk.call("tk", "windowingsystem")
        self.seen: dict[str, tuple[float, bool]] = {}  # role -> (when checked, its app is on top)

    def _visible(self, role: str, app: int, x: float, y: float) -> bool:
        """A cursor shows only while its own app window is the one on top at its spot: never over another
        app, a meeting, or anything else on the screen. Checked a few times a second, not every frame."""
        when, shown = self.seen.get(role, (0.0, False))
        if time.monotonic() - when < 0.15:
            return shown
        if self.system == "win32":
            shown = _windows_on_top(app, int(x), int(y))
        elif self.system == "x11":
            if self.shaper is None:
                self.shaper = _Shaper()
            ours = {self.shaper.screen_window(w.winfo_id()) for w, _ in self.windows.values()}
            ours.add(self.shaper.screen_window(self.root.winfo_id()))
            shown = self.shaper.on_top(app, int(x), int(y), ours)
        else:
            shown = True  # macOS: no stacking query here; the cursor follows the app's own spots
        self.seen[role] = (time.monotonic(), shown)
        return shown

    def read(self) -> None:
        try:
            marks = json.loads((config_dir() / "swarm.json").read_text())
        except (OSError, ValueError):
            marks = {}
        self.glides = motion.step(self.glides, marks if isinstance(marks, dict) else {}, time.monotonic(), time.time())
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
            canvas.shaped = system == "x11"
            if canvas.shaped and self.shaper is None:
                self.shaper = _Shaper()
        return self.windows[role]

    def frame(self) -> None:
        now = time.monotonic()
        for role, glide in self.glides.items():
            window, canvas = self._window(role)
            x, y = glide.position(now)
            if not self._visible(role, glide.window, glide.end[0], glide.end[1]):
                window.withdraw()
                continue
            if window.state() == "withdrawn":
                window.deiconify()
            canvas.delete("all")
            text = motion.label(role, glide.action, glide.detail)
            if canvas.shaped:  # the window is cut to the arrow and label, so nothing else shows
                label = 10 + int(6.2 * len(text))
                window.geometry(f"{label + 16}x40+{int(x) - 2}+{int(y) - 2}")
                canvas.configure(width=label + 16, height=40)
                canvas.create_polygon(motion.arrow(2, 2), fill=glide.colour, outline="white", width=1.5)
                canvas.create_rectangle(14, 18, 14 + label, 36, fill=glide.colour, outline="")
                canvas.create_text(19, 27, text=text, anchor="w", fill=motion.ink(glide.colour), font=("Segoe UI", 8, "bold"))
                window.update_idletasks()
                self.shaper.apply(window, motion.shape(1.1, label))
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
    state = {"open": False, "drag": None, "working": False}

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
    # While OCADE works, the bubble itself says so and holds Pause and Stop.
    working = tk.Frame(root, bg=PANEL, padx=10, pady=6)
    tk.Label(working, text="OCADE is working", fg=INK, bg=PANEL, font=("Segoe UI", 9, "bold")).pack(side="left")
    tk.Button(working, text="Pause", bg="#24304d", fg=INK, relief="flat", padx=8, font=("Segoe UI", 9), command=lambda: command("pause")).pack(side="left", padx=(8, 4))
    tk.Button(working, text="Stop", bg="#c62828", fg="white", relief="flat", padx=8, font=("Segoe UI", 9, "bold"), command=lambda: command("stop")).pack(side="left")
    status.pack(fill="x")
    entry.pack(fill="both", pady=(6, 6))
    row.pack(fill="x")

    def place(w: int, h: int) -> None:
        x = root.winfo_x() if root.winfo_ismapped() else width - w - 24
        y = root.winfo_y() if root.winfo_ismapped() else height - h - 72
        root.geometry(f"{w}x{h}+{min(x, width - w)}+{min(y, height - h)}")

    def show_working(on: bool) -> None:
        if on == state["working"] or state["open"]:
            return
        state["working"] = on
        if on:
            dot.pack_forget()
            working.pack(fill="both")
            place(250, 42)
        else:
            working.pack_forget()
            dot.pack()
            place(52, 52)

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
            show_working(line.lower().startswith("working"))
            if line and state["open"] and not entry.get("1.0", "end").strip():
                status.config(text=line[:60], fg=INK)
        except OSError:
            pass
        cursors.read()
        root.after(100, tick)

    place(52, 52)
    dot.pack()
    tick()
    cursors.frame()
    root.mainloop()
