"""The Companion's own window: is this computer connected, what is it doing, and the few buttons people need.

It opens when the Companion starts and whenever the connection changes, then tucks itself away into the tray.
It runs in its own process (like the bubble) and talks to the tray through two small files in the config folder:
status.txt, which the tray writes, and command.txt, which this window writes ("connect", "pause", "resume", "stop").
"""

from __future__ import annotations

import webbrowser

from .client import config_dir

AUTO_HIDE_MS = 8000
COLOURS = {"ok": "#3ddc97", "busy": "#5cc8f2", "wait": "#f2b84b", "off": "#8a8f8d"}


def view(status: str) -> tuple[str, str, str]:
    """(state, headline, detail) for a tray status line. State picks the dot colour and the buttons."""
    text = status.strip() or "Starting"
    low = text.lower()
    if low.startswith("working"):
        return "busy", "Working", text.split(":", 1)[-1].strip() if ":" in text else text
    if low.startswith("stopped"):
        return "wait", "Stopped", "Every agent was stopped. Select Resume to let OCADE take tasks again."
    if low.startswith("paused"):
        return "wait", "Paused", "OCADE will not start new tasks until you resume."
    if low.startswith(("connecting", "offline")):
        return "wait", "Connecting", "Finish in your browser. This window updates by itself." if "browser" in low else "Waiting for the internet."
    if low.startswith(("not connected", "disconnected", "could not")):
        return "off", "Not connected", "Connect this computer to your OCADE account."
    return "ok", "Connected", "Ready. Send a task from OCADE Control on any device." if not low.startswith("last task") else text


def send(command: str) -> None:
    (config_dir() / "command.txt").write_text(command, encoding="utf-8")


def take_command() -> str:
    """The tray reads (and clears) the window's last request."""
    path = config_dir() / "command.txt"
    try:
        command = path.read_text(encoding="utf-8").strip()
        path.unlink()
        return command
    except OSError:
        return ""


def run() -> None:  # pragma: no cover - a window, checked by hand and in the Linux desktop CI job
    import tkinter as tk

    root = tk.Tk()
    root.title("OCADE Companion")
    root.configure(bg="#0b0f0e")
    root.resizable(False, False)
    width, height = 380, 196
    root.geometry(f"{width}x{height}+{root.winfo_screenwidth() - width - 24}+{root.winfo_screenheight() - height - 72}")
    root.attributes("-topmost", True)
    font = ("Segoe UI", 10)
    head = tk.Frame(root, bg="#0b0f0e")
    head.pack(fill="x", padx=18, pady=(16, 6))
    dot = tk.Canvas(head, width=12, height=12, bg="#0b0f0e", highlightthickness=0)
    dot.pack(side="left")
    blob = dot.create_oval(1, 1, 11, 11, fill=COLOURS["off"], outline="")
    title = tk.Label(head, text="OCADE Companion", fg="#f4f1ea", bg="#0b0f0e", font=("Segoe UI Semibold", 12))
    title.pack(side="left", padx=8)
    headline = tk.Label(root, fg="#f4f1ea", bg="#0b0f0e", font=("Segoe UI Semibold", 15), anchor="w")
    headline.pack(fill="x", padx=18)
    detail = tk.Label(root, fg="#a9b3b0", bg="#0b0f0e", font=font, anchor="w", justify="left", wraplength=width - 36)
    detail.pack(fill="x", padx=18, pady=(2, 10))
    bar = tk.Frame(root, bg="#0b0f0e")
    bar.pack(fill="x", padx=18, pady=(0, 14), side="bottom")

    def button(text, command, primary=False):
        return tk.Button(bar, text=text, command=command, relief="flat", cursor="hand2", padx=12, pady=5, font=font, bd=0,
                         fg="#06100c" if primary else "#f4f1ea", bg="#3ddc97" if primary else "#1a2321",
                         activebackground="#5cf2c3" if primary else "#24302d", activeforeground="#06100c" if primary else "#f4f1ea")

    primary = button("Open OCADE", lambda: webbrowser.open("https://ocade.in/app#/control"), primary=True)
    primary.pack(side="left")
    second = button("Pause", lambda: None)
    second.pack(side="left", padx=8)
    button("Stop", lambda: send("stop")).pack(side="left")
    button("Hide", root.withdraw).pack(side="right")
    state = {"last": None, "touched": False, "hide": None}
    root.bind("<Enter>", lambda _e: state.update(touched=True))

    def refresh():
        try:
            status = (config_dir() / "status.txt").read_text(encoding="utf-8")
        except OSError:
            status = ""
        kind, line, more = view(status)
        dot.itemconfigure(blob, fill=COLOURS[kind])
        headline.configure(text=line)
        detail.configure(text=more)
        if kind == "off":
            second.configure(text="Connect", command=lambda: send("connect"))
        else:
            second.configure(text="Resume" if line in ("Paused", "Stopped") else "Pause",
                             command=lambda: send("resume" if line in ("Paused", "Stopped") else "pause"))
        if kind != state["last"]:  # the connection changed: show the window, then tuck it away once connected
            state["last"] = kind
            root.deiconify()
            if state["hide"]:
                root.after_cancel(state["hide"])
            if kind == "ok":
                state["hide"] = root.after(AUTO_HIDE_MS, lambda: None if state["touched"] else root.withdraw())
        root.after(1000, refresh)

    refresh()
    root.mainloop()
