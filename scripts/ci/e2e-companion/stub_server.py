"""Stub pairing + device-task server for the companion e2e run (stdlib only).

Implements the wire contract of supabase/functions-pending/ocade-device-pair and
ocade-device-tasks as the companion client uses it:

    POST  /functions/v1/ocade-device-pair              {code, device_name, platform} -> {device_id, token}
    GET   /functions/v1/ocade-device-tasks/tasks       -> {"tasks": [...queued, oldest first...]}
    POST  /functions/v1/ocade-device-tasks/tasks/{id}/claim   -> 200 {"claimed": true} | 409
    PATCH /functions/v1/ocade-device-tasks/tasks/{id}  {status, reason} -> 200 | 409 status_locked/invalid_transition

Every route needs ``apikey: <publishable key>``; device routes also ``Authorization: Bearer <token>``.

Test-only admin routes (loopback only, not part of the contract):

    POST /_admin/code   {"code": "123456"}                          issue a pairing code
    POST /_admin/task   {"capability", "prompt", "id"?}             queue a task for any paired device
    GET  /_admin/tasks                                              every task with status and reason
"""

import argparse
import hashlib
import json
import re
import secrets
import threading
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import unquote, urlsplit

PUBLISHABLE_KEY = "sb_publishable_e2e_stub_key"
PAIR_PATH = "/functions/v1/ocade-device-pair"
TASKS_PATH = "/functions/v1/ocade-device-tasks"
CODE_TTL_SECONDS = 600
MAX_FAILED_ATTEMPTS = 5
TASK_LIST_LIMIT = 20
REASON_LIMIT = 500
REPORTABLE = frozenset({"running", "completed", "failed", "denied", "stopped", "handed_over"})
TERMINAL = frozenset({"completed", "failed", "denied"})
STICKY = frozenset({"stopped", "handed_over"})
TRANSITIONS = {
    "queued": frozenset({"claimed", "denied"}),
    "claimed": frozenset({"running", "failed", "stopped", "handed_over"}),
    "running": frozenset({"completed", "failed", "stopped", "handed_over"}),
}
PLATFORMS = frozenset({"linux", "macos", "windows"})
_CODE = re.compile(r"[0-9]{6}")
_EPOCH = datetime(2026, 12, 10, 0, 0, 0, tzinfo=UTC)


@dataclass
class Task:
    id: str
    capability: str
    prompt: str
    created_at: str
    status: str = "queued"
    reason: str = ""
    history: list[str] = field(default_factory=lambda: ["queued"])


class StubState:
    def __init__(self, publishable_key: str = PUBLISHABLE_KEY, now=time.time) -> None:
        self.key = publishable_key
        self.now = now
        self.codes: dict[str, float] = {}
        self.used: set[str] = set()
        self.failed: dict[str, int] = {}
        self.devices: dict[str, dict[str, str]] = {}
        self.token_hashes: dict[str, str] = {}
        self.tasks: dict[str, Task] = {}
        self.lock = threading.Lock()
        self._seq = 0

    # -- admin ----------------------------------------------------------------------------------
    def issue_code(self, code: str) -> None:
        with self.lock:
            self.codes[code] = self.now()

    def add_task(self, capability: str, prompt: str, task_id: str | None = None) -> str:
        with self.lock:
            self._seq += 1
            tid = task_id or f"task-{self._seq}"
            created = (_EPOCH + timedelta(seconds=self._seq)).isoformat().replace("+00:00", "Z")
            self.tasks[tid] = Task(tid, capability, prompt, created)
            return tid

    def snapshot(self) -> list[dict[str, Any]]:
        with self.lock:
            return [
                {"id": t.id, "capability": t.capability, "status": t.status, "reason": t.reason,
                 "history": list(t.history)}
                for t in self.tasks.values()
            ]

    def status(self, task_id: str) -> str | None:
        with self.lock:
            task = self.tasks.get(task_id)
            return task.status if task else None

    # -- wire contract --------------------------------------------------------------------------
    def handle(self, method: str, target: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any]:
        path = urlsplit(target).path
        if path.startswith("/_admin/"):
            return self._admin(method, path, raw)
        with self.lock:
            if path == PAIR_PATH:
                return self._pair(method, headers, raw)
            if path == TASKS_PATH or path.startswith(TASKS_PATH + "/"):
                return self._tasks(method, path, headers, raw)
        return 404, {"error": "not_found"}

    def _admin(self, method: str, path: str, raw: bytes) -> tuple[int, Any]:
        body = _json(raw)
        if method == "POST" and path == "/_admin/code" and isinstance(body, dict):
            self.issue_code(str(body.get("code", "")))
            return 200, {"ok": True}
        if method == "POST" and path == "/_admin/task" and isinstance(body, dict):
            tid = self.add_task(str(body.get("capability", "chat.run")), str(body.get("prompt", "")), body.get("id"))
            return 201, {"id": tid}
        if method == "GET" and path == "/_admin/tasks":
            return 200, {"tasks": self.snapshot()}
        return 404, {"error": "not_found"}

    def _pair(self, method: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any]:
        if method != "POST":
            return 404, {"error": "not_found"}
        if headers.get("apikey") != self.key:
            return 401, {"error": "invalid_apikey"}
        body = _json(raw)
        if not _valid_pair_body(body):
            return 400, {"error": "invalid_request"}
        code = body["code"]
        if self.failed.get(code, 0) >= MAX_FAILED_ATTEMPTS:
            return 429, {"error": "too_many_attempts"}
        issued = self.codes.get(code)
        if issued is None or code in self.used or self.now() - issued >= CODE_TTL_SECONDS:
            self.failed[code] = self.failed.get(code, 0) + 1
            return 401, {"error": "invalid_code"}
        self.used.add(code)
        device_id = f"dev-{secrets.token_hex(8)}"
        token = secrets.token_urlsafe(32)
        self.devices[device_id] = {"name": body["device_name"], "platform": body["platform"]}
        self.token_hashes[hashlib.sha256(token.encode()).hexdigest()] = device_id
        return 200, {"device_id": device_id, "token": token}

    def _tasks(self, method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any]:
        if headers.get("apikey") != self.key:
            return 401, {"error": "invalid_apikey"}
        auth = headers.get("authorization", "")
        digest = hashlib.sha256(auth[7:].encode()).hexdigest() if auth.startswith("Bearer ") else ""
        if digest not in self.token_hashes:
            return 401, {"error": "unauthenticated"}
        rest = path[len(TASKS_PATH):]
        if method == "GET" and rest == "/tasks":
            rows = sorted((t for t in self.tasks.values() if t.status == "queued"), key=lambda t: t.created_at)
            return 200, {"tasks": [
                {"id": t.id, "capability": t.capability, "prompt": t.prompt, "created_at": t.created_at}
                for t in rows[:TASK_LIST_LIMIT]]}
        match = re.fullmatch(r"/tasks/([^/]+)(/claim)?", rest)
        if match is None:
            return 404, {"error": "not_found"}
        task = self.tasks.get(unquote(match.group(1)))
        if method == "POST" and match.group(2) == "/claim":
            if task is None or task.status != "queued":
                return 409, {"claimed": False}
            self._set(task, "claimed", "")
            return 200, {"claimed": True}
        if method == "PATCH" and match.group(2) is None:
            return self._report(task, raw)
        return 404, {"error": "not_found"}

    def _report(self, task: Task | None, raw: bytes) -> tuple[int, Any]:
        if task is None:
            return 404, {"error": "not_found"}
        body = _json(raw)
        if not isinstance(body, dict) or not isinstance(body.get("status"), str):
            return 400, {"error": "invalid_request"}
        target, reason = body["status"], body.get("reason", "")
        if target not in REPORTABLE:
            return 400, {"error": "invalid_status"}
        if not isinstance(reason, str) or len(reason) > REASON_LIMIT:
            return 400, {"error": "invalid_reason"}
        if task.status in STICKY:
            return 409, {"error": "status_locked"}
        if task.status in TERMINAL or target not in TRANSITIONS.get(task.status, frozenset()):
            return 409, {"error": "invalid_transition"}
        self._set(task, target, reason)
        return 200, {"id": task.id, "status": target}

    @staticmethod
    def _set(task: Task, status: str, reason: str) -> None:
        task.status, task.reason = status, reason
        task.history.append(status)


def _json(raw: bytes) -> Any:
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


def _valid_pair_body(body: Any) -> bool:
    if not isinstance(body, dict):
        return False
    name = body.get("device_name")
    return (isinstance(body.get("code"), str) and _CODE.fullmatch(body["code"]) is not None
            and isinstance(name, str) and 1 <= len(name) <= 64 and body.get("platform") in PLATFORMS)


class _Handler(BaseHTTPRequestHandler):
    server_version = "e2e-stub/1"

    def log_message(self, format: str, *args: Any) -> None:  # never log: bodies carry tokens
        return

    def _dispatch(self, method: str) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        headers = {k.lower(): v for k, v in self.headers.items()}
        status, payload = self.server.state.handle(method, self.path, headers, raw)  # type: ignore[attr-defined]
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = lambda self: self._dispatch("GET")  # noqa: E731
    do_POST = lambda self: self._dispatch("POST")  # noqa: E731
    do_PATCH = lambda self: self._dispatch("PATCH")  # noqa: E731


class StubServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, port: int = 0, state: StubState | None = None) -> None:
        super().__init__(("127.0.0.1", port), _Handler)
        self.state = state or StubState()

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_port}"

    def start(self) -> "StubServer":
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        return self

    def stop(self) -> None:
        self.shutdown()
        self.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    server = StubServer(args.port).start()
    print(server.url, flush=True)
    threading.Event().wait()


if __name__ == "__main__":
    main()
