"""A local HTTP fake of the two pending device edge functions.

The status machine, error codes and lockout rules are written from the contract READMEs in
``supabase/functions-pending/`` and deliberately do not import ``companion.queue``: a test that
imports the client's own transition table only proves the client agrees with itself.

Requests go over a real socket on 127.0.0.1, so headers, paths and query strings are the ones httpx
actually sends. Every request is recorded for assertions about where the token and key went.
"""

import hashlib
import json
import re
import secrets
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable
from urllib.parse import unquote, urlsplit

PUBLISHABLE_KEY = "sb_publishable_contract_test_key"
PAIR_PATH = "/functions/v1/ocade-device-pair"
TASKS_PATH = "/functions/v1/ocade-device-tasks"
CODE_TTL_SECONDS = 600
MAX_FAILED_ATTEMPTS = 5
TASK_LIST_LIMIT = 20
REASON_LIMIT = 500
DEVICE_REPORTABLE = frozenset({"running", "completed", "failed", "denied", "stopped", "handed_over"})
TERMINAL = frozenset({"completed", "failed", "denied"})
STICKY = frozenset({"stopped", "handed_over"})
DEVICE_TRANSITIONS: dict[str, frozenset[str]] = {
    "queued": frozenset({"claimed", "denied"}),
    "claimed": frozenset({"running", "failed", "stopped", "handed_over"}),
    "running": frozenset({"completed", "failed", "stopped", "handed_over"}),
}
PLATFORMS = frozenset({"linux", "macos", "windows"})
_CODE = re.compile(r"[0-9]{6}")
_EPOCH = datetime(2026, 12, 9, 10, 0, 0, tzinfo=UTC)


@dataclass(frozen=True)
class Recorded:
    method: str
    target: str
    headers: dict[str, str]
    body: bytes


@dataclass
class FakeTask:
    id: str
    device_id: str
    capability: str
    prompt: str
    created_at: str
    status: str = "queued"
    reason: str = ""


@dataclass
class FakeCloud:
    """Server state. ``handle`` is the whole HTTP surface; the HTTP layer only moves bytes."""

    now: Callable[[], float] = time.time
    codes: dict[str, float] = field(default_factory=dict)  # code -> issued at (epoch seconds)
    used_codes: set[str] = field(default_factory=set)
    failed: dict[str, int] = field(default_factory=dict)  # submitted code value -> failed attempts
    devices: dict[str, dict[str, str]] = field(default_factory=dict)
    token_hashes: dict[str, str] = field(default_factory=dict)  # sha256(token) -> device_id
    tasks: dict[str, FakeTask] = field(default_factory=dict)
    requests: list[Recorded] = field(default_factory=list)
    fail_next_patch: int | None = None  # force one PATCH to answer with this status
    _seq: int = 0
    _lock: threading.Lock = field(default_factory=threading.Lock, repr=False)
    base_url: str = ""

    # -- test setup ------------------------------------------------------------------------------

    def issue_code(self, code: str) -> None:
        self.codes[code] = self.now()

    def add_task(self, device_id: str, capability: str, prompt: str, task_id: str | None = None) -> str:
        self._seq += 1
        tid = task_id or f"task-{self._seq}"
        created = (_EPOCH + timedelta(seconds=self._seq)).isoformat().replace("+00:00", "Z")
        self.tasks[tid] = FakeTask(tid, device_id, capability, prompt, created)
        return tid

    def status(self, task_id: str) -> str:
        return self.tasks[task_id].status

    def revoke_all_tokens(self) -> None:
        self.token_hashes.clear()

    # -- HTTP surface ----------------------------------------------------------------------------

    def handle(self, method: str, target: str, headers: dict[str, str], body: bytes) -> tuple[int, Any]:
        with self._lock:
            self.requests.append(Recorded(method, target, headers, body))
            path = urlsplit(target).path
            if path == PAIR_PATH:
                return self._pair(method, headers, body)
            if path == TASKS_PATH or path.startswith(TASKS_PATH + "/"):
                return self._tasks(method, path, headers, body)
            return 404, {"error": "not_found"}

    def _pair(self, method: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any]:
        if method != "POST":
            return 404, {"error": "not_found"}
        if headers.get("apikey") != PUBLISHABLE_KEY:
            return 401, {"error": "invalid_apikey"}
        body = _json(raw)
        if not _valid_pair_body(body):
            return 400, {"error": "invalid_request"}
        code = body["code"]
        if self.failed.get(code, 0) >= MAX_FAILED_ATTEMPTS:
            return 429, {"error": "too_many_attempts"}
        issued = self.codes.get(code)
        usable = issued is not None and code not in self.used_codes and self.now() - issued < CODE_TTL_SECONDS
        if not usable:
            self.failed[code] = self.failed.get(code, 0) + 1
            return 401, {"error": "invalid_code"}
        self.used_codes.add(code)
        device_id = f"dev-{secrets.token_hex(8)}"
        token = secrets.token_urlsafe(32)
        self.devices[device_id] = {"name": body["device_name"], "platform": body["platform"]}
        self.token_hashes[hashlib.sha256(token.encode()).hexdigest()] = device_id
        return 200, {"device_id": device_id, "token": token}

    def _tasks(self, method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any]:
        if headers.get("apikey") != PUBLISHABLE_KEY:
            return 401, {"error": "invalid_apikey"}
        device_id = self._device_for(headers.get("authorization", ""))
        if device_id is None:
            return 401, {"error": "unauthorized"}
        rest = path[len(TASKS_PATH):]
        if method == "GET" and rest == "/tasks":
            return 200, {"tasks": self._queued_for(device_id)}
        match = re.fullmatch(r"/tasks/([^/]+)(/claim)?", rest)
        if match is None:
            return 404, {"error": "not_found"}
        task_id = unquote(match.group(1))
        if method == "POST" and match.group(2) == "/claim":
            return self._claim(device_id, task_id)
        if method == "PATCH" and match.group(2) is None:
            return self._report(device_id, task_id, raw)
        return 404, {"error": "not_found"}

    def _device_for(self, authorization: str) -> str | None:
        if not authorization.startswith("Bearer "):
            return None
        digest = hashlib.sha256(authorization[len("Bearer "):].encode()).hexdigest()
        return self.token_hashes.get(digest)

    def _queued_for(self, device_id: str) -> list[dict[str, str]]:
        rows = sorted(
            (t for t in self.tasks.values() if t.device_id == device_id and t.status == "queued"),
            key=lambda t: t.created_at,
        )
        return [
            {"id": t.id, "capability": t.capability, "prompt": t.prompt, "created_at": t.created_at}
            for t in rows[:TASK_LIST_LIMIT]
        ]

    def _claim(self, device_id: str, task_id: str) -> tuple[int, Any]:
        task = self.tasks.get(task_id)
        if task is None or task.device_id != device_id or task.status != "queued":
            return 409, {"claimed": False}
        task.status = "claimed"
        return 200, {"claimed": True}

    def _report(self, device_id: str, task_id: str, raw: bytes) -> tuple[int, Any]:
        task = self.tasks.get(task_id)
        if task is None or task.device_id != device_id:
            return 404, {"error": "not_found"}
        if self.fail_next_patch is not None:
            status, self.fail_next_patch = self.fail_next_patch, None
            return status, {"error": "unavailable"}
        body = _json(raw)
        if not isinstance(body, dict) or not isinstance(body.get("status"), str):
            return 400, {"error": "invalid_request"}
        target = body["status"]
        reason = body.get("reason", "")
        if target not in DEVICE_REPORTABLE:
            return 400, {"error": "invalid_status"}
        if not isinstance(reason, str) or len(reason) > REASON_LIMIT:
            return 400, {"error": "invalid_reason"}
        if task.status in STICKY:
            return 409, {"error": "status_locked"}
        if task.status in TERMINAL or target not in DEVICE_TRANSITIONS.get(task.status, frozenset()):
            return 409, {"error": "invalid_transition"}
        task.status = target
        task.reason = reason
        return 200, {"id": task.id, "status": target}


def _json(raw: bytes) -> Any:
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


def _valid_pair_body(body: Any) -> bool:
    if not isinstance(body, dict):
        return False
    name = body.get("device_name")
    return (
        isinstance(body.get("code"), str) and _CODE.fullmatch(body["code"]) is not None
        and isinstance(name, str) and 1 <= len(name) <= 64
        and body.get("platform") in PLATFORMS
    )


class _Handler(BaseHTTPRequestHandler):
    server_version = "fake-supabase/1"

    def log_message(self, format: str, *args: Any) -> None:  # keep test output quiet
        return

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_PATCH(self) -> None:
        self._dispatch("PATCH")

    def _dispatch(self, method: str) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        headers = {k.lower(): v for k, v in self.headers.items()}
        status, payload = self.server.cloud.handle(method, self.path, headers, raw)  # type: ignore[attr-defined]
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


@contextmanager
def serve_cloud() -> Iterator[FakeCloud]:
    """Serve a fresh FakeCloud on 127.0.0.1 for the duration of the block."""
    state = FakeCloud()
    server = _Server(("127.0.0.1", 0), _Handler)
    server.cloud = state  # type: ignore[attr-defined]
    thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    thread.start()
    state.base_url = f"http://127.0.0.1:{server.server_port}"
    try:
        yield state
    finally:
        server.shutdown()
        server.server_close()


def pair_device(state: FakeCloud, code: str = "123456") -> tuple[str, str]:
    """Issue a code and pair through the real client. Returns (device_id, token)."""
    import httpx

    from companion.pairing import PairingClient

    state.issue_code(code)
    with httpx.Client(trust_env=False, timeout=5.0) as http:
        client = PairingClient(
            base_url=state.base_url, publishable_key=PUBLISHABLE_KEY, http=http,
            device_name="contract-test", platform="linux")
        paired = client.pair(code)
    return paired.device_id, paired.token
