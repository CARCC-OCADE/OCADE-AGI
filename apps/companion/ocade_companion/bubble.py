"""The floating bubble: a small always-on-top dot. Click it for a mini composer that sends a task to this
computer; it shows the live status line while OCADE works, and the coloured cursor of the agent acting.

It runs in its own process (Tk wants its own main thread; the tray has pystray's). While the person types
here, OCADE's screen actions wait (tools.TYPING_PAUSE), so a task never types into the message."""

from __future__ import annotations

import json
import time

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

    # One coloured cursor per swarm agent: beside the real pointer for the agent holding the mouse,
    # stacked in a column next to the bubble for agents working through files and app APIs.
    tags: dict[str, tuple] = {}

    def tag_for(role: str):
        if role not in tags:
            window = tk.Toplevel(root)
            window.overrideredirect(True)
            window.attributes("-topmost", True)
            label = tk.Label(window, text=role, fg="white", font=("Segoe UI", 8, "bold"), padx=6, pady=1)
            label.pack()
            tags[role] = (window, label)
        return tags[role]

    def tick() -> None:
        try:
            line = (config_dir() / "status.txt").read_text(encoding="utf-8").strip()
            if line and state["open"] and not entry.get("1.0", "end").strip():
                status.config(text=line[:60], fg=INK)
        except OSError:
            pass
        try:
            marks = json.loads((config_dir() / "swarm.json").read_text())
        except (OSError, ValueError):
            marks = {}
        live = {role: m for role, m in marks.items() if isinstance(m, dict) and time.time() - m.get("at", 0) < 2.5}
        column = 0
        for role, mark in sorted(live.items()):
            window, label = tag_for(role)
            label.config(bg=mark.get("colour", "#2a4bd7"), text=f"{role} · {mark.get('action', '')}"[:40])
            if "x" in mark:
                window.geometry(f"+{int(mark['x']) + 14}+{int(mark['y']) + 16}")
            else:
                window.geometry(f"+{root.winfo_x() - 170}+{root.winfo_y() + column * 22}")
                column += 1
            window.deiconify()
        for role, (window, _) in tags.items():
            if role not in live:
                window.withdraw()
        root.after(250, tick)

    place(52, 52)
    dot.pack()
    tick()
    root.mainloop()
