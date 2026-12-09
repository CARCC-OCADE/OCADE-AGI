"""Task queue backends.

Two implementations share one contract (``TaskQueue``):

* ``SupabaseTaskQueue`` talks to the ``ocade-device-tasks`` edge function (contract in
  ``supabase/functions-pending/ocade-device-tasks/README.md``).
* ``LocalFileTaskQueue`` keeps the same status machine in a JSON file. Tests use it, and so can an
  offline companion.

Both enforce the same transitions and the same sticky statuses, so behaviour does not depend on the
backend.
"""

import json
import os
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping
from urllib.parse import quote

import httpx

from companion.errors import QueueError, StatusLocked
from companion.urls import require_https

QUEUED = "queued"
CLAIMED = "claimed"
RUNNING = "running"
COMPLETED = "completed"
FAILED = "failed"
DENIED = "denied"
STOPPED = "stopped"
HANDED_OVER = "handed_over"

STICKY_STATUSES = frozenset({STOPPED, HANDED_OVER})
TRANSITIONS: Mapping[str, frozenset[str]] = {
    QUEUED: frozenset({CLAIMED, DENIED}),
    CLAIMED: frozenset({RUNNING, FAILED, STOPPED, HANDED_OVER}),
    RUNNING: frozenset({COMPLETED, FAILED, STOPPED, HANDED_OVER}),
}
REPORTABLE_STATUSES = frozenset({RUNNING, COMPLETED, FAILED, DENIED, STOPPED, HANDED_OVER})
MAX_PROMPT_CHARS = 20_000
MAX_QUEUED_TASKS = 100
TASK_ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")  # UUIDs from Supabase, short ids locally


@dataclass(frozen=True)
class Task:
    id: str
    capability: str
    prompt: str = field(repr=False)
    created_at: str = ""

    @classmethod
    def from_mapping(cls, raw: Mapping[str, Any]) -> "Task":
        """Parse one task at the boundary; a malformed task is a queue error, never a guess."""
        task_id, capability, prompt = raw.get("id"), raw.get("capability"), raw.get("prompt")
        created = raw.get("created_at", "")
        if not all(isinstance(v, str) and v for v in (task_id, capability, prompt)) or not isinstance(created, str):
            raise QueueError("task record is malformed")
        if not TASK_ID_PATTERN.fullmatch(task_id):
            raise QueueError("task id is malformed")
        return cls(id=task_id, capability=capability, prompt=prompt, created_at=created)


class TaskQueue(ABC):
    @abstractmethod
    def list_queued(self) -> list[Task]:
        """Tasks waiting for this device, oldest first."""

    @abstractmethod
    def claim(self, task_id: str) -> bool:
        """Move a queued task to claimed. False when someone else already holds it."""

    @abstractmethod
    def report(self, task_id: str, status: str, reason: str = "") -> None:
        """Record a status change. Raises ``StatusLocked`` for a sticky task."""


def _check_report(status: str) -> None:
    if status not in REPORTABLE_STATUSES:
        raise QueueError(f"unknown task status: {status}")


class LocalFileTaskQueue(TaskQueue):
    """A JSON file ``{"tasks": [...]}`` written atomically. Single-process use only."""

    def __init__(self, path: Path) -> None:
        self._path = path

    def add_task(self, task_id: str, capability: str, prompt: str) -> None:
        """Queue a task (what the web app would do on the Supabase side)."""
        if not TASK_ID_PATTERN.fullmatch(task_id):
            raise QueueError("task id is malformed")
        if len(prompt) > MAX_PROMPT_CHARS:
            raise QueueError(f"prompt is longer than {MAX_PROMPT_CHARS} characters")
        data = self._read()
        if sum(1 for row in data["tasks"] if row.get("status") == QUEUED) >= MAX_QUEUED_TASKS:
            raise QueueError(f"the queue already holds {MAX_QUEUED_TASKS} queued tasks")
        data["tasks"].append({
            "id": task_id, "capability": capability, "prompt": prompt,
            "created_at": str(len(data["tasks"])), "status": QUEUED, "reason": "",
        })
        self._write(data)

    def status_of(self, task_id: str) -> str | None:
        for row in self._read()["tasks"]:
            if row["id"] == task_id:
                return row["status"]
        return None

    def reason_of(self, task_id: str) -> str | None:
        for row in self._read()["tasks"]:
            if row["id"] == task_id:
                return row.get("reason", "")
        return None

    def list_queued(self) -> list[Task]:
        rows = [row for row in self._read()["tasks"] if row.get("status") == QUEUED]
        return [Task.from_mapping(row) for row in rows[:MAX_QUEUED_TASKS]]

    def claim(self, task_id: str) -> bool:
        data = self._read()
        for row in data["tasks"]:
            if row["id"] == task_id and row.get("status") == QUEUED:
                row["status"] = CLAIMED
                self._write(data)
                return True
        return False

    def report(self, task_id: str, status: str, reason: str = "") -> None:
        _check_report(status)
        data = self._read()
        for row in data["tasks"]:
            if row["id"] != task_id:
                continue
            current = row.get("status", QUEUED)
            if current in STICKY_STATUSES:
                raise StatusLocked(f"task is {current}; status cannot change")
            if status not in TRANSITIONS.get(current, frozenset()):
                raise QueueError(f"invalid transition {current} -> {status}")
            row["status"] = status
            row["reason"] = reason[:500]
            self._write(data)
            return
        raise QueueError("unknown task")

    def _read(self) -> dict[str, Any]:
        if not self._path.exists():
            return {"tasks": []}
        try:
            data = json.loads(self._path.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise QueueError("local task file is not valid JSON") from exc
        if not isinstance(data, dict) or not isinstance(data.get("tasks"), list):
            raise QueueError("local task file has the wrong shape")
        return data

    def _write(self, data: dict[str, Any]) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_name(self._path.name + ".tmp")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        os.replace(tmp, self._path)


class SupabaseTaskQueue(TaskQueue):
    """Calls ``ocade-device-tasks``. The device token is sent only in the Authorization header."""

    def __init__(self, *, base_url: str, publishable_key: str, device_token: str, http: httpx.Client) -> None:
        require_https(base_url, "supabase_url")
        self._base = base_url.rstrip("/") + "/functions/v1/ocade-device-tasks"
        self._headers = {"apikey": publishable_key, "Authorization": f"Bearer {device_token}"}
        self._http = http

    def list_queued(self) -> list[Task]:
        response = self._http.get(self._base + "/tasks", headers=self._headers)
        if response.status_code != 200:
            raise QueueError(f"task list failed (HTTP {response.status_code})")
        rows = _json_object(response).get("tasks")
        if not isinstance(rows, list):
            raise QueueError("task list has the wrong shape")
        return [Task.from_mapping(row) for row in rows[:MAX_QUEUED_TASKS] if isinstance(row, dict)]

    def claim(self, task_id: str) -> bool:
        response = self._http.post(self._task_url(task_id) + "/claim", headers=self._headers)
        if response.status_code == 409:
            return False
        if response.status_code != 200:
            raise QueueError(f"claim failed (HTTP {response.status_code})")
        return _json_object(response).get("claimed") is True

    def report(self, task_id: str, status: str, reason: str = "") -> None:
        _check_report(status)
        response = self._http.patch(
            self._task_url(task_id), json={"status": status, "reason": reason[:500]}, headers=self._headers)
        if response.status_code == 409 and _error_code(response) == "status_locked":
            raise StatusLocked("task is in a sticky status; status cannot change")
        if response.status_code != 200:
            raise QueueError(f"status update failed (HTTP {response.status_code})")

    def _task_url(self, task_id: str) -> str:
        return f"{self._base}/tasks/{quote(task_id, safe='')}"


def _json_object(response: httpx.Response) -> dict[str, Any]:
    try:
        body = response.json()
    except ValueError as exc:
        raise QueueError("queue answered with a non-JSON body") from exc
    if not isinstance(body, dict):
        raise QueueError("queue answered with the wrong shape")
    return body


def _error_code(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        return ""
    return str(body.get("error", "")) if isinstance(body, dict) else ""
