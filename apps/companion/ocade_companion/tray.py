"""System-tray app: waits quietly for tasks from ocade.in and carries them out."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

from .agent import run_task
from .client import ApiError, Device, call, config_dir

POLL_SECONDS = 3


def ask(kind: str, title: str, text: str) -> str | None:
    """Shows a Tk dialog in a child process, which is safe from any thread on every OS.

    The child writes its answer to a file, because a windowed (frozen) app has no stdout.
    """
    with tempfile.TemporaryDirectory() as folder:
        answer = Path(folder) / "answer.txt"
        launcher = [sys.executable] if getattr(sys, "frozen", False) else [sys.executable, "-m", "ocade_companion"]
        subprocess.run([*launcher, "--dialog", kind, title, text, str(answer)], check=False, timeout=900)
        try:
            return answer.read_text(encoding="utf-8").strip() or None
        except OSError:
            return None


def dialog(kind: str, title: str, text: str, answer: str) -> None:
    """The child side of ask()."""
    import tkinter
    from tkinter import messagebox, simpledialog

    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", 1)
    value = messagebox.askyesno(title, text) if kind == "yes" else simpledialog.askstring(title, text, parent=root)
    Path(answer).write_text("" if value is None else str(value), encoding="utf-8")


class Settings:
    def __init__(self):
        self.path = config_dir() / "settings.json"
        try:
            self.values = json.loads(self.path.read_text())
        except (OSError, ValueError):
            self.values = {}

    def get(self, key: str, default: bool) -> bool:
        return bool(self.values.get(key, default))

    def toggle(self, key: str, default: bool) -> None:
        self.values[key] = not self.get(key, default)
        self.path.write_text(json.dumps(self.values))


class Tray:
    def __init__(self):
        self.device = Device()
        self.settings = Settings()
        self.status = "Waiting for tasks" if self.device.token else "Not paired"
        self.paused = False
        self.stop = threading.Event()
        self.icon = None

    def pair(self, *_):
        code = ask("text", "Pair OCADE Companion", "Enter the 8-character code shown on ocade.in/app:")
        if not code:
            return
        try:
            self.device.pair(code)
            self.set_status("Paired - waiting for tasks")
        except ApiError as error:
            self.set_status(f"Pairing failed ({error.code})")

    def set_status(self, text: str):
        self.status = text
        if self.icon:
            self.icon.title = f"OCADE Companion - {text}"
            self.icon.update_menu()

    def loop(self):
        while not self.stop.wait(POLL_SECONDS):
            if self.paused or not self.device.token:
                continue
            try:
                task = call("poll", {}, self.device.token).get("task")
            except ApiError as error:
                if error.status == 401:
                    self.device.forget()
                    self.set_status("Disconnected from ocade.in")
                continue
            except OSError:
                self.set_status("Offline - retrying")
                continue
            if not task:
                continue
            if self.settings.get("ask", True) and ask("yes", "OCADE task", f"Allow OCADE to do this?\n\n{task['goal']}") != "True":
                call("report", {"task_id": task["id"], "status": "failed", "result": "declined on the computer"},
                     self.device.token)
                continue
            self.set_status("Working: " + task["goal"][:60])
            status, _ = run_task(self.device.token, task)
            self.set_status(f"Last task {status}")
            if self.settings.get("quit_after_task", False):
                self.quit()

    def quit(self, *_):
        self.stop.set()
        if self.icon:
            self.icon.stop()

    def run(self):
        import pystray
        from PIL import Image, ImageDraw

        image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        draw = ImageDraw.Draw(image)
        draw.ellipse((6, 6, 58, 58), fill=(37, 99, 235, 255))
        draw.ellipse((22, 14, 54, 46), fill=(220, 38, 38, 230))
        item = pystray.MenuItem
        menu = pystray.Menu(
            item(lambda _: self.status, None, enabled=False),
            item("Pair with ocade.in...", self.pair),
            item("Pause", self.toggle_pause, checked=lambda _: self.paused),
            item("Ask before each task", lambda *_: self.settings.toggle("ask", True),
                 checked=lambda _: self.settings.get("ask", True)),
            item("Quit after each task", lambda *_: self.settings.toggle("quit_after_task", False),
                 checked=lambda _: self.settings.get("quit_after_task", False)),
            item("Unpair this computer", self.unpair),
            item("Quit", self.quit),
        )
        self.icon = pystray.Icon("ocade-companion", image, "OCADE Companion", menu)
        threading.Thread(target=self.loop, daemon=True).start()
        if not self.device.token:
            threading.Thread(target=self.pair, daemon=True).start()
        self.icon.run()

    def toggle_pause(self, *_):
        self.paused = not self.paused
        self.set_status("Paused" if self.paused else "Waiting for tasks")

    def unpair(self, *_):
        self.device.forget()
        self.set_status("Not paired")
