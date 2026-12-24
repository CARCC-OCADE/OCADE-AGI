"""Progress reports and speed numbers. Steps never wait for a report: they are queued and sent by one background
thread per task, several at a time, in order, and kept until the internet is back."""

from __future__ import annotations

import threading
import time

from . import secrets, stop
from .client import ApiError, call as send

# How long a person usually needs for the same step, in seconds. Only used for the time-saved estimate.
HAND = {"invoke": 4, "click": 3, "tap": 3, "press_keys": 2, "launch_app": 6, "open_app": 5, "browser": 6, "office": 8, "run_command": 20, "video_edit": 60, "render": 120,
        "open_path": 4, "open_folder": 5, "focus_window": 2, "read_screen": 2, "read_file": 10, "ask_pc": 60, "mcp": 10}


def by_hand(name: str, args: dict) -> float:
    if name in ("type_text", "write_file"):
        return len(str(args.get("text") or args.get("content") or "")) / 5  # about 60 words a minute
    if name == "create_spreadsheet":
        return 20 + 3 * sum(len(row) for sheet in args.get("sheets") or [] for row in sheet.get("rows") or [])
    if name == "office" and args.get("action") == "set":
        values = args.get("values")
        return 3 * sum(len(row) if isinstance(row, list) else 1 for row in (values if isinstance(values, list) else [values]))
    return HAND.get(name, 1)


class Reporter:
    def __init__(self, token: str, task_id: str, call=send):
        self.token, self.task, self._call = token, task_id, call
        self._queue: list[dict] = []
        self._cond = threading.Condition()
        self._busy = False
        self._thread: threading.Thread | None = None

    def add(self, entry: dict) -> None:
        if not self.token:
            return
        entry = {**entry, "note": secrets.mask(entry.get("note", ""))[:120], "output": secrets.mask(entry.get("output", ""))[:300]}
        with self._cond:
            self._queue.append(entry)
            if self._thread is None:
                self._thread = threading.Thread(target=self._work, daemon=True)
                self._thread.start()
            self._cond.notify_all()

    def _work(self) -> None:
        wait = 0.5
        while True:
            with self._cond:
                if not self._queue and not self._cond.wait_for(lambda: bool(self._queue), timeout=5):
                    self._thread = None
                    return
                batch, self._busy = self._queue[:20], True
            try:
                body = {"task_id": self.task, "entry": batch[0]} if len(batch) == 1 else {"task_id": self.task, "entries": batch}
                reply = self._call("report", body, self.token) or {}
                if reply.get("status") == "cancelled":  # stopped on ocade.in: seen here even without the push channel
                    stop.cancel(self.task)
                wait = 0.5
            except ApiError as error:
                if error.code == "network" or error.status >= 500:
                    with self._cond:
                        self._busy = False
                    time.sleep(wait)
                    wait = min(wait * 2, 30)
                    continue
            with self._cond:
                del self._queue[:len(batch)]
                self._busy = False
                self._cond.notify_all()

    def flush(self, timeout: float = 5) -> bool:
        with self._cond:
            return self._cond.wait_for(lambda: not self._queue and not self._busy, timeout=timeout)


class Stats:
    """Counts for the speed card. The time a person would have needed is an estimate and is always shown as one."""

    def __init__(self) -> None:
        self.started, self.steps, self.hand, self.from_skill = time.monotonic(), 0, 0.0, False
        self._lock = threading.Lock()

    def step(self, name: str, args: dict) -> None:
        with self._lock:
            self.steps += 1
            self.hand += by_hand(name, args)

    def body(self) -> dict:
        seconds = time.monotonic() - self.started
        return {"steps": self.steps, "seconds": round(seconds, 2), "saved_estimate": round(max(0.0, self.hand - seconds)), "from_skill": self.from_skill}
