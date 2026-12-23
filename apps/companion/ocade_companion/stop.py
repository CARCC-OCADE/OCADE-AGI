"""The panic stop: one key on the computer, one button in the tray, bubble or web app, and every agent halts.

`halt` sets one flag that everything watches: planning calls, waits, commands and browser work return within a
fraction of a second. Ctrl+Alt+Q (or the Pause key) triggers it from any app."""

from __future__ import annotations

import platform
import subprocess
import threading
import time

HOTKEY = "Ctrl+Alt+Q"
_halted = threading.Event()
_cancelled: set[str] = set()
_bound: set[str] = set()  # tasks with a thread at work
_task = threading.local()
_running: set[subprocess.Popen] = set()
_guard = threading.Lock()


class Stopped(Exception):
    """Raised inside a task's thread when it must end now."""


def bind(task_id: str) -> None:
    _task.id = task_id
    if task_id:
        _bound.add(task_id)


def current() -> str:
    return getattr(_task, "id", "")


def halt() -> None:
    """Stops everything on this computer, including the programs its commands started. Each task is marked as well, so
    one that has not noticed yet stays stopped after a quick Resume."""
    _halted.set()
    _cancelled.update(tuple(_bound))
    with _guard:
        running = list(_running)
    for proc in running:
        kill(proc)


def resume() -> None:
    _halted.clear()


def cancel(task_id: str) -> None:
    _cancelled.add(task_id)


def forget(task_id: str) -> None:
    _cancelled.discard(task_id)
    _bound.discard(task_id)


def stopped() -> bool:
    return _halted.is_set() or current() in _cancelled


def check() -> None:
    if stopped():
        raise Stopped


def sleep(seconds: float) -> None:
    """time.sleep that ends the moment the task is stopped."""
    end = time.monotonic() + seconds
    while (left := end - time.monotonic()) > 0:
        check()
        time.sleep(min(left, 0.05))
    check()


def waiting(work, *args, **kwargs):
    """Runs a blocking call (a planning request) so that a stop does not wait for it. Its late answer is dropped."""
    box: dict = {}
    done = threading.Event()

    def target():
        try:
            box["value"] = work(*args, **kwargs)
        except BaseException as error:  # health: allow BLE001 -- handed to the waiting thread, which raises it
            box["error"] = error
        done.set()

    threading.Thread(target=target, daemon=True).start()
    while not done.wait(0.05):
        check()
    check()
    if "error" in box:
        raise box["error"]
    return box["value"]


def kill(proc: subprocess.Popen) -> None:
    """Ends a command and everything it started."""
    import os
    import signal

    try:
        if platform.system() == "Windows":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, check=False, timeout=5)
        else:
            os.killpg(proc.pid, signal.SIGKILL)
    except (OSError, subprocess.TimeoutExpired):
        proc.kill()


def run(command: list[str], timeout: float, **kwargs) -> tuple[int, str, str]:
    """subprocess.run that a stop ends at once. Returns (exit code, stdout, stderr)."""
    group = {"creationflags": 0x00000200 | 0x08000000} if platform.system() == "Windows" else {"start_new_session": True}
    proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace", **group, **kwargs)
    with _guard:
        _running.add(proc)
    deadline = time.monotonic() + timeout
    try:
        while True:
            try:
                out, err = proc.communicate(timeout=0.05)
                check()
                return proc.returncode, out, err
            except subprocess.TimeoutExpired:
                if stopped():
                    kill(proc)
                    raise Stopped from None
                if time.monotonic() > deadline:
                    kill(proc)
                    raise
    finally:
        with _guard:
            _running.discard(proc)


def listen(on_stop) -> str:
    """Watches for the stop key in every app. Returns what is watched, or "" where the system does not allow it."""
    if platform.system() == "Windows":
        ready: list[str] = []
        started = threading.Event()
        threading.Thread(target=_windows_hotkeys, args=(on_stop, ready, started), daemon=True).start()
        started.wait(3)
        return " or ".join(ready)
    try:
        from pynput import keyboard
    except Exception:  # health: allow BLE001 -- no display or no permission: the tray, bubble and web Stop buttons remain
        return ""
    keys = keyboard.GlobalHotKeys({"<ctrl>+<alt>+q": on_stop})
    keys.daemon = True
    keys.start()
    return HOTKEY


def _windows_hotkeys(on_stop, ready: list[str], started: threading.Event) -> None:
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    no_repeat, alt, control = 0x4000, 0x0001, 0x0002
    for number, (mods, key, name) in enumerate(((control | alt, 0x51, HOTKEY), (0, 0x13, "Pause")), 1):
        if user32.RegisterHotKey(None, number, mods | no_repeat, key):
            ready.append(name)
    started.set()
    message = wintypes.MSG()
    while user32.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
        if message.message == 0x0312:  # WM_HOTKEY
            on_stop()
