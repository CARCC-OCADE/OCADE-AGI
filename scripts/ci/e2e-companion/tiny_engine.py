"""A tiny fake of the engine's /v1/runs API (stdlib only), for e2e runs without a Gemini key and for
deterministic STOP / approval checks.

Routes, as ``companion.engine.EngineClient`` uses them (Bearer auth on all but /_test):
    GET  /v1/health
    POST /v1/runs {"input": ...}              -> 202 {"run_id"}   (Idempotency-Key honoured)
    GET  /v1/runs/{id}/events                 -> text/event-stream, ``data: {...}`` frames with ``seq``
    POST /v1/runs/{id}/stop                   -> 200, or 409 when the run already ended
    POST /v1/runs/{id}/approval {choice, request_id} -> 200, or 409 when nothing is pending
    GET  /_test/runs                          -> what each run saw (prompt, approval choices, stopped)

The prompt picks the behaviour: contains NEEDS_APPROVAL -> emits ``approval.request`` and waits for the
answer (``once`` completes, anything else fails the run); contains SLOW -> runs until stopped;
contains TINY_REFERENCE_RUN -> runs the program named by TINY_REFERENCE in TINY_REFERENCE_CWD (a scenario's
reference solution, see scenarios.json) and completes or fails with its exit code; otherwise completes at once.
"""

import argparse
import json
import os
import secrets
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlsplit

APPROVAL_WAIT_SECONDS = 60.0
SLOW_MAX_SECONDS = 120.0
REFERENCE_TIMEOUT_SECONDS = 240.0


class Run:
    def __init__(self, run_id: str, prompt: str) -> None:
        self.id = run_id
        self.prompt = prompt
        self.events: list[dict[str, Any]] = []
        self.cond = threading.Condition()
        self.ended = False
        self.stopped = False
        self.pending_request: str | None = None
        self.choices: list[str] = []
        self.answer: str | None = None

    def emit(self, name: str, **fields: Any) -> None:
        with self.cond:
            self.events.append({"event": name, "seq": len(self.events), "run_id": self.id, **fields})
            if name in ("run.completed", "run.failed", "run.cancelled"):
                self.ended = True
            self.cond.notify_all()

    def work(self) -> None:
        self.emit("run.started")
        if "NEEDS_APPROVAL" in self.prompt:
            request_id = f"req-{secrets.token_hex(4)}"
            with self.cond:
                self.pending_request = request_id
            self.emit("approval.request", request_id=request_id, choices=["once", "deny"])
            with self.cond:
                self.cond.wait_for(lambda: self.answer is not None or self.stopped, timeout=APPROVAL_WAIT_SECONDS)
                answer, self.pending_request = self.answer, None
            if self.stopped:
                return self.emit("run.cancelled")
            if answer != "once":
                return self.emit("run.failed", error="approval denied" if answer else "approval timed out")
        if "SLOW" in self.prompt:
            with self.cond:
                self.cond.wait_for(lambda: self.stopped, timeout=SLOW_MAX_SECONDS)
            if self.stopped:
                return self.emit("run.cancelled")
        if "TINY_REFERENCE_RUN" in self.prompt:
            return self._run_reference()
        self.emit("run.completed", output="ok")

    def _run_reference(self) -> None:
        """Stand-in for the agent when there is no Gemini key: run the scenario's reference program."""
        program, cwd = os.environ.get("TINY_REFERENCE", ""), os.environ.get("TINY_REFERENCE_CWD", "")
        if not (program and cwd and os.path.isfile(program)):
            return self.emit("run.failed", error="no reference program configured")
        try:
            proc = subprocess.run([sys.executable, program], cwd=cwd, capture_output=True, text=True, timeout=REFERENCE_TIMEOUT_SECONDS)
        except subprocess.TimeoutExpired:
            return self.emit("run.failed", error="reference program timed out")
        if proc.returncode != 0:
            return self.emit("run.failed", error=f"reference program exited {proc.returncode}: {proc.stderr[-300:]}")
        self.emit("run.completed", output="reference program done")


class EngineState:
    def __init__(self, api_key: str) -> None:
        self.api_key = api_key
        self.runs: dict[str, Run] = {}
        self.idem: dict[str, str] = {}
        self.lock = threading.Lock()

    def summary(self) -> list[dict[str, Any]]:
        with self.lock:
            return [{"id": r.id, "prompt": r.prompt, "choices": list(r.choices), "stopped": r.stopped,
                     "ended": r.ended, "events": [e["event"] for e in r.events]} for r in self.runs.values()]


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "tiny-engine/1"

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send(self, status: int, payload: Any) -> None:
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self) -> Any:
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        try:
            return json.loads(raw) if raw else {}
        except ValueError:
            return {}

    def _authorised(self) -> bool:
        return self.headers.get("Authorization") == f"Bearer {self.server.state.api_key}"  # type: ignore[attr-defined]

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        state: EngineState = self.server.state  # type: ignore[attr-defined]
        if path == "/_test/runs":
            return self._send(200, {"runs": state.summary()})
        if not self._authorised():
            return self._send(401, {"error": "unauthorized"})
        if path == "/v1/health":
            return self._send(200, {"status": "ok"})
        parts = path.strip("/").split("/")
        if len(parts) == 4 and parts[:2] == ["v1", "runs"] and parts[3] == "events" and parts[2] in state.runs:
            return self._stream(state.runs[parts[2]])
        self._send(404, {"error": "not_found"})

    def _stream(self, run: Run) -> None:
        last = int(self.headers.get("Last-Event-ID", "-1"))
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        sent = last + 1
        try:
            while True:
                with run.cond:
                    run.cond.wait_for(lambda: len(run.events) > sent or run.ended, timeout=1.0)
                    batch, done = run.events[sent:], run.ended and len(run.events) <= sent
                if not batch:
                    if done:
                        return
                    self.wfile.write(b": ping\n\n")
                    self.wfile.flush()
                    continue
                for event in batch:
                    self.wfile.write(b"data: " + json.dumps(event).encode() + b"\n\n")
                    sent = event["seq"] + 1
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            return

    def do_POST(self) -> None:
        state: EngineState = self.server.state  # type: ignore[attr-defined]
        if not self._authorised():
            return self._send(401, {"error": "unauthorized"})
        parts = urlsplit(self.path).path.strip("/").split("/")
        body = self._body()
        if parts == ["v1", "runs"]:
            prompt = body.get("input") if isinstance(body, dict) else None
            if not isinstance(prompt, str) or not prompt:
                return self._send(400, {"error": "invalid_request"})
            key = self.headers.get("Idempotency-Key", "")
            with state.lock:
                if key and key in state.idem:
                    return self._send(202, {"run_id": state.idem[key], "status": "started"})
                run = Run(f"run_{secrets.token_hex(6)}", prompt)
                state.runs[run.id] = run
                if key:
                    state.idem[key] = run.id
            threading.Thread(target=run.work, daemon=True).start()
            return self._send(202, {"run_id": run.id, "status": "started"})
        if len(parts) == 4 and parts[:2] == ["v1", "runs"] and parts[2] in state.runs:
            run = state.runs[parts[2]]
            if parts[3] == "stop":
                with run.cond:
                    if run.ended:
                        return self._send(409, {"error": "not_active"})
                    run.stopped = True
                    run.cond.notify_all()
                return self._send(200, {"status": "stopping"})
            if parts[3] == "approval":
                with run.cond:
                    if run.pending_request is None or run.ended:
                        return self._send(409, {"error": "nothing_pending"})
                    choice = body.get("choice") if isinstance(body, dict) else None
                    run.choices.append(str(choice))
                    run.answer = str(choice)
                    run.cond.notify_all()
                return self._send(200, {"status": "ok"})
        self._send(404, {"error": "not_found"})


class TinyEngine(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, port: int, api_key: str) -> None:
        super().__init__(("127.0.0.1", port), _Handler)
        self.state = EngineState(api_key)

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_port}"

    def start(self) -> "TinyEngine":
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        return self

    def stop(self) -> None:
        self.shutdown()
        self.server_close()


def main() -> None:
    """Run as the companion's ``engine_argv`` child: the key comes from API_SERVER_KEY, like the real engine."""
    import os

    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8642)
    args = parser.parse_args()
    key = os.environ.get("API_SERVER_KEY", "")
    if len(key) < 16:
        raise SystemExit("API_SERVER_KEY missing or too short")
    TinyEngine(args.port, key).serve_forever()


if __name__ == "__main__":
    main()
