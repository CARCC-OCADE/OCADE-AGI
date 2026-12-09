"""Test doubles: a scripted engine behind httpx.MockTransport, an in-memory keyring, and helpers.

The fake engine speaks the same routes as ``gateway/platforms/api_server_runs.py``. Event scripts are
lists of items: a dict becomes one SSE frame, a callable runs while the stream is being read (so a test
can call the relay mid-run), and ``DROP`` ends the stream with a transport error.
"""

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx
from keyring.backend import KeyringBackend
from keyring.errors import NoKeyringError, PasswordDeleteError

from companion.engine import EngineClient
from companion.permissions import ApprovalPolicy, CapabilityPolicy, KillSwitch, PermissionGate
from companion.queue import LocalFileTaskQueue
from companion.relay import TaskRelay

ENGINE_KEY = "engine-key-for-tests-0123456789"
DROP = object()


class MemoryKeyring(KeyringBackend):
    priority = 1

    def __init__(self) -> None:
        self.values: dict[tuple[str, str], str] = {}

    def set_password(self, service_name: str, username: str, password: str) -> None:
        self.values[(service_name, username)] = password

    def get_password(self, service_name: str, username: str) -> str | None:
        return self.values.get((service_name, username))

    def delete_password(self, service_name: str, username: str) -> None:
        if (service_name, username) not in self.values:
            raise PasswordDeleteError("not stored")
        del self.values[(service_name, username)]


class NoBackendKeyring(KeyringBackend):
    priority = 1

    def set_password(self, service_name: str, username: str, password: str) -> None:
        raise NoKeyringError("no backend on this machine")

    def get_password(self, service_name: str, username: str) -> str | None:
        raise NoKeyringError("no backend on this machine")

    def delete_password(self, service_name: str, username: str) -> None:
        raise NoKeyringError("no backend on this machine")


class FakeEngine:
    """Records every call and streams scripted events per run id."""

    def __init__(self) -> None:
        self.key = ENGINE_KEY
        self.health_ok = True
        self.down = False
        self.start_status = 202
        self.started: list[dict[str, Any]] = []
        self.stopped: list[str] = []
        self.stop_failures = 0  # the next N stop calls answer 500
        self.stop_attempts = 0
        self.approvals: list[dict[str, Any]] = []
        self.requests: list[httpx.Request] = []
        self.event_ids: list[str] = []
        self._scripts: dict[str, list[list[Any]]] = {}
        self._counter = 0

    def script(self, run_id: str, *plans: list[Any]) -> None:
        self._scripts.setdefault(run_id, []).extend(list(plan) for plan in plans)

    def handler(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("engine is not listening")
        self.requests.append(request)
        if request.headers.get("authorization") != f"Bearer {self.key}":
            return httpx.Response(401, json={"error": "unauthorized"})
        path, method = request.url.path, request.method
        if path == "/v1/health":
            return httpx.Response(200 if self.health_ok else 503, json={"status": "ok"})
        if path == "/v1/runs" and method == "POST":
            return self._start(request)
        parts = path.strip("/").split("/")
        if len(parts) >= 4 and parts[:2] == ["v1", "runs"]:
            run_id, action = parts[2], parts[3]
            if action == "events" and method == "GET":
                return self._events(run_id, request)
            if action == "stop" and method == "POST":
                self.stop_attempts += 1
                if self.stop_failures:
                    self.stop_failures -= 1
                    return httpx.Response(500, json={"error": "stop failed"})
                self.stopped.append(run_id)
                return httpx.Response(200, json={"run_id": run_id, "status": "stopping"})
            if action == "approval" and method == "POST":
                return self._approval(run_id, request)
        return httpx.Response(404, json={"error": "not_found"})

    def _start(self, request: httpx.Request) -> httpx.Response:
        if self.start_status != 202:
            return httpx.Response(self.start_status, json={"error": "refused"})
        self._counter += 1
        run_id = f"run-{self._counter}"
        body = json.loads(request.content)
        self.started.append({"run_id": run_id, "input": body.get("input"),
                             "idempotency": request.headers.get("idempotency-key")})
        return httpx.Response(202, json={"run_id": run_id, "status": "queued", "replayed": False})

    def _approval(self, run_id: str, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        self.approvals.append({"run_id": run_id, **body})
        return httpx.Response(200, json={"run_id": run_id, "resolved": 1})

    def _events(self, run_id: str, request: httpx.Request) -> httpx.Response:
        last = request.headers.get("last-event-id")
        if last is not None:
            self.event_ids.append(last)
        plan = self._scripts[run_id].pop(0) if self._scripts.get(run_id) else []
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, content=_stream(plan))


def _stream(plan: list[Any]):
    for item in plan:
        if item is DROP:
            raise httpx.ReadError("connection dropped by test")
        if callable(item):
            item()
            continue
        yield f"id: {item.get('seq', '')}\ndata: {json.dumps(item)}\n\n".encode()


@dataclass
class Harness:
    relay: TaskRelay
    queue: LocalFileTaskQueue
    engine: FakeEngine
    kill: KillSwitch
    gate: PermissionGate
    sleeps: list[float] = field(default_factory=list)

    def add_task(self, task_id: str = "t1", capability: str = "chat.run", prompt: str = "hello") -> None:
        self.queue.add_task(task_id, capability, prompt)


def make_harness(
    directory: Path,
    *,
    engine: FakeEngine | None = None,
    capabilities: frozenset[str] = frozenset({"chat.run"}),
    approved_commands: frozenset[str] = frozenset(),
    queue: LocalFileTaskQueue | None = None,
    sleep: Callable[[float], object] | None = None,
) -> Harness:
    engine = engine or FakeEngine()
    kill = KillSwitch(directory)
    gate = PermissionGate(CapabilityPolicy(capabilities), kill, ApprovalPolicy(approved_commands))
    http = httpx.Client(transport=httpx.MockTransport(engine.handler))
    client = EngineClient(base_url="https://engine.test", api_key=engine.key, http=http)
    tasks = queue or LocalFileTaskQueue(directory / "tasks.json")
    sleeps: list[float] = []
    relay = TaskRelay(queue=tasks, engine=client, gate=gate, sleep=sleep or sleeps.append)
    return Harness(relay=relay, queue=tasks, engine=engine, kill=kill, gate=gate, sleeps=sleeps)


def status_of(queue: LocalFileTaskQueue, task_id: str) -> str | None:
    return queue.status_of(task_id)


def approval_event(request_id: str = "req-1", seq: int = 1, *, command: str = "ls",
                   smart_denied: bool = False, choices: list[str] | None = None) -> dict[str, Any]:
    """An ``approval.request`` shaped like the engine's (gateway/platforms/api_server.py)."""
    event: dict[str, Any] = {"event": "approval.request", "request_id": request_id, "seq": seq,
                             "choices": ["once", "deny"] if choices is None else choices,
                             "command": command, "description": "run a command"}
    if smart_denied:
        event["smart_denied"] = True
    return event


def terminal_event(name: str = "run.completed", seq: int = 9) -> dict[str, Any]:
    return {"event": name, "seq": seq}
