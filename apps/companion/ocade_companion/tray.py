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

from . import automations, journal, permissions, stop, system, undo, updater
from .agent import run_task
from .client import ApiError, Device, call, config_dir
from .screen import open_windows
from .wake import Wake

POLL_SECONDS = 1.5  # while the instant channel is down
BACKUP_SECONDS = 20.0  # while it is up
STATE_SECONDS = 30.0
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

    def hold(self) -> int:
        """The next free slot, waiting for one: an automation may take the last one at any moment."""
        with self._cond:
            self._cond.wait_for(lambda: bool(self._free))
            return self._free.pop(0)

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
        try:
            subprocess.run([*launcher, "--dialog", kind, title, text, str(answer)], check=False, timeout=900)
            return answer.read_text(encoding="utf-8").strip() or None
        except (OSError, subprocess.TimeoutExpired):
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
        self.status = "Waiting for tasks" if self.device.token else "Not connected"
        self.paused = False
        self.stop = threading.Event()
        self.icon = None
        self.bubble = None
        self.slots = Slots()
        self.window = None
        self.look = threading.Event()
        self.wake = Wake(self.look.set)
        self.rules: dict[str, str] = {}
        self.watcher = automations.Watcher(self.automatic)
        self.lock = None
        self.active: set[str] = set()  # tasks being worked on in this program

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
        """The open windows and this computer's state ride along every 30 seconds, for the web app."""
        now = time.monotonic()
        if now - getattr(self, "_state_at", -1e9) < STATE_SECONDS:
            return {}
        self._state_at = now
        return {"apps": open_windows(), "state": permissions.report(self.settings.get("autostart", True))}

    def next_task(self) -> dict | None:
        """One look at ocade.in for work. The reply also brings the app rules and the instant channel."""
        reply = call("poll", self.poll_body(), self.device.token)
        self.rules = reply.get("rules") or {}
        self.wake.use(reply.get("wake"))
        return reply.get("task")

    def carry_on(self):
        """After a restart: goes on with this computer's unfinished tasks and sends results kept while offline."""
        journal.send_outcomes(self.device.token)
        for task in call("running", {}, self.device.token).get("tasks") or []:
            if task["id"] not in self.active:  # the internet was gone, not this program: those are still at work
                self.begin(task, self.slots.hold())

    def begin(self, task: dict, slot: int, token: str | None = None):
        self.active.add(task["id"])
        threading.Thread(target=self.work, args=(task, slot, token), daemon=True).start()

    def loop(self):
        carried = False
        while not self.stop.is_set():
            self.look.wait(BACKUP_SECONDS if self.wake.up.is_set() else POLL_SECONDS)
            self.look.clear()
            if self.stop.is_set():
                return
            if self.paused or not self.device.token:
                continue
            self.slots.wait()  # only take a task when a slot is free, so queued tasks stay cancellable
            try:
                if not carried:
                    self.carry_on()
                    carried = True
                task = self.next_task()
            except ApiError as error:
                if error.status == 401:
                    self.device.forget()
                    self.set_status("Disconnected from ocade.in")
                elif error.code == "network":
                    self.set_status("Offline - saved skills still work")
                    carried = False
                continue
            if self.status.startswith("Offline"):
                self.set_status("Connected - waiting for tasks")
            if not task:
                continue
            self.look.set()  # another one may be waiting already
            direct = str((task.get("scope") or [""])[0]).startswith("do:")
            if not direct and self.settings.get("ask", False) and ask("yes", "OCADE task", f"Allow OCADE to do this?\n\n{task['goal']}") != "True":
                try:
                    call("report", {"task_id": task["id"], "status": "failed", "result": "declined on the computer"}, self.device.token)
                except ApiError:
                    journal.keep_outcome({"task_id": task["id"], "status": "failed", "result": "declined on the computer"})
                    carried = False
                continue
            self.begin(task, self.slots.hold())

    def housekeeping(self):
        """Once a second: the window's buttons and the automations. Now and then: old backups and updates."""
        next_update = time.monotonic() + 120
        undo.tidy()
        while not self.stop.wait(1):
            self.obey_window()
            if not self.paused:
                try:
                    self.watcher.tick()
                except Exception as error:  # health: allow BLE001 -- this thread also carries the window's Stop button
                    self.set_status(f"An automation could not look ({error})")
            if time.monotonic() > next_update and not self.slots.busy():
                next_update = time.monotonic() + updater.CHECK_EVERY
                self.update()

    def update(self):
        try:
            result = updater.update(self.release_lock)
        except (updater.Refused, OSError, ValueError):
            return  # offline, or nothing genuine to install: look again later
        if result == "updated":
            self.quit()
        elif result:
            self.lock = single_instance()
            self.set_status(result)

    def release_lock(self):
        """The new version needs this one's place before it can say that it works."""
        if self.lock:
            self.lock.close()

    def automatic(self, item: dict, values: dict):
        """An automation fired: its skill runs here, with the internet or without."""
        slot = self.slots.take()
        if slot is None:
            return self.set_status(f"Skipped {item['name']}: OCADE is busy")
        task = {"id": f"auto-{item['id']}-{int(time.time())}", "goal": json.dumps({"id": item["skill"], "values": values}), "scope": ["do:skill"], "title": item["name"]}
        self.begin(task, slot, "")

    def panic(self, *_):
        """Stops every agent on this computer now, then tells ocade.in so the other devices stop too."""
        stop.halt()
        self.paused = True
        self.set_status("Stopped - everything halted")
        threading.Thread(target=self._panic_everywhere, daemon=True).start()

    def _panic_everywhere(self):
        if self.device.token:
            try:
                call("stop-all", {}, self.device.token)
            except ApiError:
                pass  # offline: this computer has stopped, and that is what the key promises

    def obey_window(self):
        """Carries out what was pressed in the Companion window."""
        from .panel import take_command

        command = take_command()
        if command == "connect" and not self.device.token:
            threading.Thread(target=self.pair, daemon=True).start()
        elif command == "stop":
            self.panic()
        elif command in ("pause", "resume") and self.paused != (command == "pause"):
            self.toggle_pause()

    def show_window(self, *_):
        if not (self.window and self.window.poll() is None):
            self.window = subprocess.Popen([*system.launcher(), "--window"])

    def work(self, task: dict, slot: int, token: str | None = None):
        """One task in its own thread, so several tasks run at once instead of queueing behind each other.
        Slot 0 may use the real mouse and keyboard; the others work in the background with their own cursor."""
        from .team import WORKER_COLOURS
        from .tools import set_agent

        set_agent(f"Task {slot + 1}" if slot else "", WORKER_COLOURS[slot % len(WORKER_COLOURS)] if slot else "", background=slot > 0)
        try:
            self.set_status(f"Working on {self.slots.busy()} task(s): " + (task.get("title") or task["goal"])[:60])
            status, _ = run_task(self.device.token if token is None else token, task, rules=self.rules)
            self.set_status(f"Last task {status}")
        finally:
            set_agent("", "")
            self.active.discard(task["id"])
            self.slots.give(slot)
        if self.settings.get("quit_after_task", False) and not self.slots.busy():
            self.quit()

    def quit(self, *_):
        self.stop.set()
        self.look.set()
        self.wake.close()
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
            item(f"Stop everything ({stop.HOTKEY})", self.panic),
            item("Saved skills", self.skill_menu()),
            item("Pause", self.toggle_pause, checked=lambda _: self.paused),
            item("Ask before each task", lambda *_: self.settings.toggle("ask", False),
                 checked=lambda _: self.settings.get("ask", False)),
            item("Start with this computer", self.toggle_autostart, checked=lambda _: self.settings.get("autostart", True)),
            item("Show floating bubble", self.toggle_bubble, checked=lambda _: self.settings.get("bubble", True)),
            item("Quit after each task", lambda *_: self.settings.toggle("quit_after_task", False),
                 checked=lambda _: self.settings.get("quit_after_task", False)),
            item("Disconnect this computer", self.disconnect, visible=lambda _: bool(self.device.token)),
            item("Quit", self.quit),
        )
        self.icon = pystray.Icon("ocade-companion", image, "OCADE Companion", menu)
        self.integrate()
        self.show_bubble(self.settings.get("bubble", True))
        self.show_window()
        threading.Thread(target=self.loop, daemon=True).start()
        threading.Thread(target=self.housekeeping, daemon=True).start()
        stop.listen(self.panic)
        if not self.device.token:
            threading.Thread(target=self.pair, daemon=True).start()
        self.icon.run()

    def skill_menu(self):
        """Saved skills run from here with no internet and no model."""
        import pystray

        from . import skills

        def entries():
            found = [s for s in skills.all_skills() if not s["params"]][:15]
            if not found:
                yield pystray.MenuItem("None yet. Finished tasks are saved here.", None, enabled=False)
            for skill in found:
                yield pystray.MenuItem(skill["name"][:60], lambda _i, _m, s=skill: self.automatic({"id": s["id"], "skill": s["id"], "name": s["name"]}, {}))

        return pystray.Menu(entries)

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
        if not self.paused:
            stop.resume()
            self.look.set()
        self.set_status("Paused" if self.paused else "Waiting for tasks")

    def disconnect(self, *_):
        self.device.disconnect()
        self.wake.close()
        self.set_status("Not connected")
