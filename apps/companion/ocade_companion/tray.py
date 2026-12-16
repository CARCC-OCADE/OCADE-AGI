"""System-tray app: waits quietly for tasks from ocade.in and carries them out."""

from __future__ import annotations

import json
import socket
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from pathlib import Path

from . import system

from .agent import run_task
from .client import ApiError, Device, call, config_dir
from .screen import open_windows

POLL_SECONDS = 1.5
PARALLEL = 4  # tasks this computer works on at the same time


class Slots:
    """A fixed set of numbered slots: which parallel task is which agent (colour and cursor)."""

    def __init__(self, size: int = PARALLEL):
        self._free = list(range(size))
        self._size = size
        self._cond = threading.Condition()

    def take(self) -> int | None:
        with self._cond:
            return self._free.pop(0) if self._free else None

    def give(self, slot: int) -> None:
        with self._cond:
            self._free.append(slot)
            self._free.sort()
            self._cond.notify()

    def wait(self) -> None:
        with self._cond:
            self._cond.wait_for(lambda: bool(self._free))

    def busy(self) -> int:
        with self._cond:
            return self._size - len(self._free)
INSTANCE_PORT = 47791


def single_instance() -> socket.socket | None:
    """Holds a loopback port while a tray runs; None means another tray already does."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind(("127.0.0.1", INSTANCE_PORT))
    except OSError:
        sock.close()
        return None
    sock.listen(1)
    return sock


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
        self.bubble = None
        self.slots = Slots()
        self.window = None

    def pair(self, *_):
        """Opens ocade.in, where the signed-in browser connects this computer. Nothing to type."""
        self.set_status("Connecting - finish in your browser")
        try:
            ok = self.device.connect(webbrowser.open, wait=self.stop.wait)
        except ApiError as error:
            ok = False
            self.set_status(f"Could not connect ({error.code})")
            return
        self.set_status("Connected - waiting for tasks" if ok else "Not connected - choose Connect to try again")

    def set_status(self, text: str):
        self.status = text
        try:
            (config_dir() / "status.txt").write_text(text, encoding="utf-8")
        except OSError:
            pass
        if self.icon:
            self.icon.title = f"OCADE Companion - {text}"
            self.icon.update_menu()

    def poll_body(self) -> dict:
        """The open windows ride along every 30 seconds, for the web app's @ menu."""
        now = time.monotonic()
        if now - getattr(self, "_apps_at", -1e9) < 30:
            return {}
        self._apps_at = now
        return {"apps": open_windows()}

    def loop(self):
        while not self.stop.wait(POLL_SECONDS):
            self.obey_window()
            if self.paused or not self.device.token:
                continue
            self.slots.wait()  # only take a task when a slot is free, so queued tasks stay cancellable
            try:
                task = call("poll", self.poll_body(), self.device.token).get("task")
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
            if self.settings.get("ask", False) and ask("yes", "OCADE task", f"Allow OCADE to do this?\n\n{task['goal']}") != "True":
                call("report", {"task_id": task["id"], "status": "failed", "result": "declined on the computer"},
                     self.device.token)
                continue
            slot = self.slots.take()
            threading.Thread(target=self.work, args=(task, slot), daemon=True).start()

    def obey_window(self):
        """Carries out what was pressed in the Companion window."""
        from .panel import take_command

        command = take_command()
        if command == "connect" and not self.device.token:
            threading.Thread(target=self.pair, daemon=True).start()
        elif command in ("pause", "resume") and self.paused != (command == "pause"):
            self.toggle_pause()

    def show_window(self, *_):
        if not (self.window and self.window.poll() is None):
            self.window = subprocess.Popen([*system.launcher(), "--window"])

    def work(self, task: dict, slot: int):
        """One task in its own thread, so several tasks run at once instead of queueing behind each other.
        Slot 0 may use the real mouse and keyboard; the others work in the background with their own cursor."""
        from .team import WORKER_COLOURS
        from .tools import set_agent

        set_agent(f"Task {slot + 1}" if slot else "", WORKER_COLOURS[slot % len(WORKER_COLOURS)] if slot else "", background=slot > 0)
        try:
            self.set_status(f"Working on {self.slots.busy()} task(s): " + task["goal"][:60])
            status, _ = run_task(self.device.token, task)
            self.set_status(f"Last task {status}")
        finally:
            set_agent("", "")
            self.slots.give(slot)
        if self.settings.get("quit_after_task", False) and not self.slots.busy():
            self.quit()

    def quit(self, *_):
        self.stop.set()
        self.show_bubble(False)
        if self.window:
            self.window.terminate()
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
            item(lambda _: self.status, self.show_window, default=True),
            item("Open OCADE Companion", self.show_window),
            item("Connect to ocade.in", self.pair, visible=lambda _: not self.device.token),
            item("Pause", self.toggle_pause, checked=lambda _: self.paused),
            item("Ask before each task", lambda *_: self.settings.toggle("ask", False),
                 checked=lambda _: self.settings.get("ask", False)),
            item("Start with this computer", self.toggle_autostart, checked=lambda _: self.settings.get("autostart", True)),
            item("Show floating bubble", self.toggle_bubble, checked=lambda _: self.settings.get("bubble", True)),
            item("Quit after each task", lambda *_: self.settings.toggle("quit_after_task", False),
                 checked=lambda _: self.settings.get("quit_after_task", False)),
            item("Unpair this computer", self.unpair),
            item("Quit", self.quit),
        )
        self.icon = pystray.Icon("ocade-companion", image, "OCADE Companion", menu)
        self.integrate()
        self.show_bubble(self.settings.get("bubble", True))
        self.show_window()
        threading.Thread(target=self.loop, daemon=True).start()
        if not self.device.token:
            threading.Thread(target=self.pair, daemon=True).start()
        self.icon.run()

    def integrate(self):
        """Every start: keep the ocade:// link and the start-with-computer entry pointing at this copy."""
        try:
            system.register_link()
            system.set_autostart(self.settings.get("autostart", True))
        except OSError as error:
            self.set_status(f"Could not register with the system ({error})")

    def show_bubble(self, on: bool):
        if on and not (self.bubble and self.bubble.poll() is None):
            self.bubble = subprocess.Popen([*system.launcher(), "--bubble"])
        elif not on and self.bubble:
            self.bubble.terminate()
            self.bubble = None

    def toggle_bubble(self, *_):
        self.settings.toggle("bubble", True)
        self.show_bubble(self.settings.get("bubble", True))

    def toggle_autostart(self, *_):
        self.settings.toggle("autostart", True)
        system.set_autostart(self.settings.get("autostart", True))

    def toggle_pause(self, *_):
        self.paused = not self.paused
        self.set_status("Paused" if self.paused else "Waiting for tasks")

    def unpair(self, *_):
        self.device.forget()
        self.set_status("Not paired")
