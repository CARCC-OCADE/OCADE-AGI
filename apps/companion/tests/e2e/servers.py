"""In-process HTTP doubles for the end-to-end test: a device-tasks server and a run engine.

Both listen on 127.0.0.1 with an ephemeral port and speak the wire contracts the companion uses:

* ``MockDeviceTasks`` serves ``ocade-device-pair`` and ``ocade-device-tasks`` (contracts in
  ``supabase/functions-pending``), including the status machine and the sticky statuses.
* ``MockEngine`` serves ``/v1/health`` and the ``/v1/runs`` routes (``engine.py`` is the client).
  Each run streams scripted progress, then waits. The test decides how it ends: ``release`` sends
  ``run.completed``, a stop from the companion sends ``run.cancelled`` and closes the stream.

Responses are plain HTTP/1.0 with ``Connection: close``, so the SSE body ends when the handler returns.
"""

import json
import secrets
import ssl
import subprocess
import threading
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

TASKS_PREFIX = "/functions/v1/ocade-device-tasks"
PAIR_PATH = "/functions/v1/ocade-device-pair"


def make_loopback_tls(directory: Path) -> tuple[ssl.SSLContext, Path]:
    """A self-signed certificate for 127.0.0.1, written under ``directory``.

    The companion requires https for Supabase, so the device-tasks double serves https. The client side
    trusts the certificate by pointing ``SSL_CERT_FILE`` at the returned path (httpx reads it by default).
    """
    cert, key = directory / "device-tasks-cert.pem", directory / "device-tasks-key.pem"
    subprocess.run(
        ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(key), "-out", str(cert),
         "-days", "2", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"],
        check=True, capture_output=True)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert, key)
    return context, cert

# Same transitions the contract and LocalFileTaskQueue enforce.
TRANSITIONS = {
    "queued": {"claimed", "denied"},
    "claimed": {"running", "failed", "stopped", "handed_over"},
    "running": {"completed", "failed", "stopped", "handed_over"},
}
STICKY = {"stopped", "handed_over"}


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class _BaseServer:
    """Owns a ThreadingHTTPServer on 127.0.0.1:<ephemeral> and runs it on a daemon thread."""

    def __init__(self, handler: type[BaseHTTPRequestHandler], tls: ssl.SSLContext | None = None) -> None:
        self._httpd = _Server(("127.0.0.1", 0), handler)
        scheme = "http"
        if tls is not None:
            self._httpd.socket = tls.wrap_socket(self._httpd.socket, server_side=True)
            scheme = "https"
        self._httpd.owner = self  # type: ignore[attr-defined]
        self.base_url = f"{scheme}://127.0.0.1:{self._httpd.server_address[1]}"
        self._thread = threading.Thread(target=self._httpd.serve_forever, name="mock-server", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def close(self) -> None:
        self._httpd.shutdown()
        self._httpd.server_close()


def _read_json(handler: BaseHTTPRequestHandler) -> Any:
    length = int(handler.headers.get("Content-Length") or 0)
    raw = handler.rfile.read(length) if length else b""
    return json.loads(raw) if raw else None


def _send_json(handler: BaseHTTPRequestHandler, status: int, body: dict[str, Any]) -> None:
    payload = json.dumps(body).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(payload)))
    handler.send_header("Connection", "close")
    handler.end_headers()
    handler.wfile.write(payload)


# -- device tasks -----------------------------------------------------------------------------------


@dataclass
class TaskRow:
    id: str
    capability: str
    prompt: str
    status: str = "queued"
    reason: str = ""
    history: list[str] = field(default_factory=list)


class MockDeviceTasks(_BaseServer):
    """The website side of the device protocol: issues pairing codes, queues tasks, records status."""

    def __init__(self, *, publishable_key: str, pairing_code: str, tls: ssl.SSLContext) -> None:
        super().__init__(_DeviceTasksHandler, tls=tls)
        self.publishable_key = publishable_key
        self._lock = threading.Lock()
        self._codes = {pairing_code}  # single use, like the real function
        self._tokens: dict[str, str] = {}  # token -> device id
        self.tasks: dict[str, TaskRow] = {}
        self.refused_transitions: list[tuple[str, str]] = []
        self.progress: dict[str, list[tuple[int, str, str]]] = {}  # task id -> (seq, kind, text), in arrival order

    # called from handler threads
    def pair(self, code: str, device_name: str) -> dict[str, str] | None:
        with self._lock:
            if code not in self._codes:
                return None
            self._codes.discard(code)
            token = "dev-" + secrets.token_urlsafe(24)
            self._tokens[token] = "device-e2e"
            return {"device_id": "device-e2e", "token": token, "device_name": device_name}

    def device_for(self, token: str) -> str | None:
        with self._lock:
            return self._tokens.get(token)

    def enqueue(self, task_id: str, capability: str, prompt: str) -> None:
        with self._lock:
            self.tasks[task_id] = TaskRow(id=task_id, capability=capability, prompt=prompt, history=["queued"])

    def status(self, task_id: str) -> str | None:
        with self._lock:
            row = self.tasks.get(task_id)
            return row.status if row else None

    def snapshot(self, task_id: str) -> TaskRow:
        with self._lock:
            row = self.tasks[task_id]
            return TaskRow(row.id, row.capability, row.prompt, row.status, row.reason, list(row.history))

    def list_queued(self) -> list[dict[str, str]]:
        with self._lock:
            return [
                {"id": r.id, "capability": r.capability, "prompt": r.prompt, "created_at": r.id}
                for r in self.tasks.values() if r.status == "queued"
            ][:20]

    def claim(self, task_id: str) -> bool:
        with self._lock:
            row = self.tasks.get(task_id)
            if row is None or row.status != "queued":
                return False
            row.status = "claimed"
            row.history.append("claimed")
            return True

    def update(self, task_id: str, status: str, reason: str) -> tuple[int, dict[str, str]]:
        with self._lock:
            row = self.tasks.get(task_id)
            if row is None:
                return 404, {"error": "not_found"}
            if row.status in STICKY:
                return 409, {"error": "status_locked"}
            if status not in TRANSITIONS.get(row.status, set()):
                self.refused_transitions.append((row.status, status))
                return 409, {"error": "invalid_transition"}
            row.status = status
            row.reason = reason
            row.history.append(status)
            return 200, {"id": task_id, "status": status}

    def record_progress(self, task_id: str, seq: int, kind: str, text: str) -> tuple[int, dict[str, str]]:
        with self._lock:
            row = self.tasks.get(task_id)
            if row is None:
                return 404, {"error": "not_found"}
            if row.status in STICKY:
                return 409, {"error": "status_locked"}
            if row.status not in ("claimed", "running"):
                return 409, {"error": "invalid_status"}
            events = self.progress.setdefault(task_id, [])
            if not any(s == seq for s, _, _ in events):
                events.append((seq, kind, text))
            return 200, {"ok": "true"}


class _DeviceTasksHandler(BaseHTTPRequestHandler):
    server: _Server

    @property
    def owner(self) -> MockDeviceTasks:
        return self.server.owner  # type: ignore[attr-defined]

    def log_message(self, format: str, *args: object) -> None:  # keep test output quiet
        return

    def _device(self) -> str | None:
        if self.headers.get("apikey") != self.owner.publishable_key:
            return None
        auth = self.headers.get("Authorization") or ""
        return self.owner.device_for(auth[7:]) if auth.startswith("Bearer ") else None

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path == PAIR_PATH:
            return self._pair()
        if path == TASKS_PREFIX + "/progress":
            return self._progress()
        if not path.startswith(TASKS_PREFIX + "/tasks/") or not path.endswith("/claim"):
            return _send_json(self, 404, {"error": "not_found"})
        if self._device() is None:
            return _send_json(self, 401, {"error": "unauthorized"})
        task_id = path[len(TASKS_PREFIX + "/tasks/"):-len("/claim")]
        if self.owner.claim(task_id):
            return _send_json(self, 200, {"claimed": True})
        return _send_json(self, 409, {"claimed": False})

    def do_GET(self) -> None:
        if urlparse(self.path).path != TASKS_PREFIX + "/tasks":
            return _send_json(self, 404, {"error": "not_found"})
        if self._device() is None:
            return _send_json(self, 401, {"error": "unauthorized"})
        return _send_json(self, 200, {"tasks": self.owner.list_queued()})

    def _progress(self) -> None:
        if self._device() is None:
            return _send_json(self, 401, {"error": "unauthorized"})
        body = _read_json(self) or {}
        status, payload = self.owner.record_progress(
            str(body.get("task_id", "")), int(body.get("seq", 0)), str(body.get("kind", "")), str(body.get("text", "")))
        return _send_json(self, status, payload)

    def do_PATCH(self) -> None:
        path = urlparse(self.path).path
        prefix = TASKS_PREFIX + "/tasks/"
        if not path.startswith(prefix):
            return _send_json(self, 404, {"error": "not_found"})
        if self._device() is None:
            return _send_json(self, 401, {"error": "unauthorized"})
        body = _read_json(self) or {}
        status, payload = self.owner.update(path[len(prefix):], str(body.get("status", "")), str(body.get("reason", "")))
        return _send_json(self, status, payload)

    def _pair(self) -> None:
        if self.headers.get("apikey") != self.owner.publishable_key:
            return _send_json(self, 401, {"error": "invalid_apikey"})
        body = _read_json(self) or {}
        issued = self.owner.pair(str(body.get("code", "")), str(body.get("device_name", "")))
        if issued is None:
            return _send_json(self, 401, {"error": "invalid_code"})
        return _send_json(self, 200, {"device_id": issued["device_id"], "token": issued["token"]})


# -- engine -----------------------------------------------------------------------------------------


class _Run:
    def __init__(self, run_id: str, prompt: str) -> None:
        self.run_id = run_id
        self.prompt = prompt
        self.frames: list[dict[str, Any]] = []
        self.closed = False
        self.stopped = False


class MockEngine(_BaseServer):
    """The local engine's run API. Every run emits progress first and then waits for the test."""

    def __init__(self, *, api_key: str) -> None:
        super().__init__(_EngineHandler)
        self.api_key = api_key
        self._cond = threading.Condition()
        self._runs: dict[str, _Run] = {}
        self.stop_requests: list[str] = []

    def start_run(self, prompt: str) -> str:
        with self._cond:
            run_id = f"run-{len(self._runs) + 1}"
            run = _Run(run_id, prompt)
            run.frames = [
                {"event": "tool.started", "tool": "terminal", "seq": 1},
                {"event": "message.interim", "text": "reading the downloads folder", "seq": 2},
                {"event": "tool.completed", "tool": "terminal", "seq": 3},
            ]
            self._runs[run_id] = run
            self._cond.notify_all()
            return run_id

    def finish(self, run_id: str, output: str) -> None:
        """Emit run.completed for a run and end its stream."""
        with self._cond:
            run = self._runs[run_id]
            if not run.closed:
                run.frames.append({"event": "run.completed", "output": output, "seq": len(run.frames) + 1})
                run.closed = True
                self._cond.notify_all()

    def stop(self, run_id: str) -> bool:
        """Engine-side stop: emit run.cancelled and end the stream. False when the run is no longer active."""
        with self._cond:
            self.stop_requests.append(run_id)
            run = self._runs.get(run_id)
            if run is None or run.closed:
                return False
            run.stopped = True
            run.frames.append({"event": "run.cancelled", "error": "stopped by client", "seq": len(run.frames) + 1})
            run.closed = True
            self._cond.notify_all()
            return True

    def run_state(self, run_id: str) -> _Run | None:
        with self._cond:
            return self._runs.get(run_id)

    def run_ids(self) -> list[str]:
        with self._cond:
            return list(self._runs)

    def close_all(self) -> None:
        """Teardown: end every open stream so no handler thread stays blocked."""
        with self._cond:
            for run in self._runs.values():
                run.closed = True
            self._cond.notify_all()


class _EngineHandler(BaseHTTPRequestHandler):
    server: _Server

    @property
    def owner(self) -> MockEngine:
        return self.server.owner  # type: ignore[attr-defined]

    def log_message(self, format: str, *args: object) -> None:
        return

    def _authorised(self) -> bool:
        return self.headers.get("Authorization") == f"Bearer {self.owner.api_key}"

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/v1/health":
            return _send_json(self, 200, {"status": "ok"})
        parts = path.strip("/").split("/")
        if not self._authorised():
            return _send_json(self, 401, {"error": "unauthorized"})
        if len(parts) == 4 and parts[:2] == ["v1", "runs"] and parts[3] == "events":
            return self._stream(parts[2])
        return _send_json(self, 404, {"error": "not_found"})

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if not self._authorised():
            return _send_json(self, 401, {"error": "unauthorized"})
        if path == "/v1/runs":
            body = _read_json(self) or {}
            run_id = self.owner.start_run(str(body.get("input", "")))
            return _send_json(self, 202, {"run_id": run_id, "status": "queued"})
        parts = path.strip("/").split("/")
        if len(parts) == 4 and parts[:2] == ["v1", "runs"] and parts[3] == "stop":
            if self.owner.stop(parts[2]):
                return _send_json(self, 200, {"run_id": parts[2], "status": "stopping"})
            return _send_json(self, 409, {"error": "not_active"})
        return _send_json(self, 404, {"error": "not_found"})

    def _stream(self, run_id: str) -> None:
        cond = self.owner._cond
        run = self.owner.run_state(run_id)
        if run is None:
            return _send_json(self, 404, {"error": "not_found"})
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()
        sent = 0
        while True:
            with cond:
                while sent >= len(run.frames) and not run.closed:
                    cond.wait(timeout=0.05)
                pending = run.frames[sent:]
                sent = len(run.frames)
                done = run.closed
            for frame in pending:
                self.wfile.write(f"id: {frame['seq']}\ndata: {json.dumps(frame)}\n\n".encode())
            self.wfile.flush()
            if done and sent >= len(run.frames):
                return
