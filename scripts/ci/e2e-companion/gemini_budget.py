"""Local forwarding proxy that bounds Gemini spend during the companion e2e run (stdlib only).

The engine is pointed at it with
``GEMINI_BASE_URL=http://127.0.0.1:<port>/generativelanguage.googleapis.com`` (the engine only treats a
base URL as the native Gemini API when it contains that host name, so the host stays in the path and
this proxy strips it). Every request is forwarded to the upstream with the caller's own headers, so the
API key is never read, stored or logged here.

* Counts requests. After ``MAX_GEMINI_CALLS`` (default 30) it answers 429 instead of forwarding.
* Caps the output size of each request: ``generationConfig.maxOutputTokens`` /
  ``generation_config.max_output_tokens`` / ``max_tokens`` are lowered to ``MAX_OUTPUT_TOKENS``
  (default 2048) or added when absent.
* ``GET /_budget`` returns ``{"count", "rejected", "max_calls", "max_output_tokens"}``; with
  ``--count-file`` the same JSON is rewritten after every request.
"""

import argparse
import http.client
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlsplit

DEFAULT_UPSTREAM = "https://generativelanguage.googleapis.com"
HOST_PREFIX = "/generativelanguage.googleapis.com"
_HOP_BY_HOP = frozenset({"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te",
                         "trailers", "transfer-encoding", "upgrade", "host", "content-length", "accept-encoding"})
_RESPONSE_DROP = frozenset({"connection", "keep-alive", "transfer-encoding", "content-length"})


def clamp_output_tokens(body: Any, limit: int) -> Any:
    """Lower (or add) the output-token cap in a Gemini request body. Non-objects pass through."""
    if not isinstance(body, dict):
        return body
    for outer, inner in (("generationConfig", "maxOutputTokens"), ("generation_config", "max_output_tokens")):
        cfg = body.get(outer)
        if isinstance(cfg, dict):
            current = cfg.get(inner)
            cfg[inner] = min(current, limit) if isinstance(current, int) and current > 0 else limit
            return body
    for key in ("max_tokens", "max_completion_tokens"):
        if isinstance(body.get(key), int):
            body[key] = min(body[key], limit)
            return body
    if "contents" in body:
        body["generationConfig"] = {"maxOutputTokens": limit}
    return body


class Budget:
    def __init__(self, max_calls: int, max_output_tokens: int, count_file: str | None = None) -> None:
        self.max_calls = max_calls
        self.max_output_tokens = max_output_tokens
        self.count_file = count_file
        self.count = 0
        self.rejected = 0
        self._lock = threading.Lock()

    def admit(self) -> bool:
        with self._lock:
            if self.count >= self.max_calls:
                self.rejected += 1
                self._save()
                return False
            self.count += 1
            self._save()
            return True

    def as_dict(self) -> dict[str, int]:
        return {"count": self.count, "rejected": self.rejected, "max_calls": self.max_calls,
                "max_output_tokens": self.max_output_tokens}

    def _save(self) -> None:
        if self.count_file:
            with open(self.count_file, "w", encoding="utf-8") as handle:
                json.dump(self.as_dict(), handle)


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "gemini-budget/1"

    def log_message(self, format: str, *args: Any) -> None:  # never log: URLs may carry ?key=
        return

    def _reply(self, status: int, payload: dict[str, Any]) -> None:
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _forward(self) -> None:
        proxy: BudgetProxy = self.server  # type: ignore[assignment]
        budget = proxy.budget
        if self.path.split("?", 1)[0] == "/_budget":
            return self._reply(200, budget.as_dict())
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        if not budget.admit():
            return self._reply(429, {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED",
                                               "message": f"e2e budget of {budget.max_calls} Gemini calls reached"}})
        if raw:
            try:
                raw = json.dumps(clamp_output_tokens(json.loads(raw), budget.max_output_tokens)).encode()
            except ValueError:
                pass
        target = self.path[len(HOST_PREFIX):] if self.path.startswith(HOST_PREFIX) else self.path
        headers = {k: v for k, v in self.headers.items() if k.lower() not in _HOP_BY_HOP}
        headers["Content-Length"] = str(len(raw))
        up = proxy.upstream
        conn_cls = http.client.HTTPSConnection if up.scheme == "https" else http.client.HTTPConnection
        conn = conn_cls(up.hostname, up.port, timeout=300)
        try:
            conn.request(self.command, (up.path.rstrip("/") + target) or "/", body=raw or None, headers=headers)
            resp = conn.getresponse()
            self.send_response(resp.status)
            for key, value in resp.getheaders():
                if key.lower() not in _RESPONSE_DROP:
                    self.send_header(key, value)
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            while chunk := resp.read1(65536):
                self.wfile.write(chunk)
                self.wfile.flush()
        except (OSError, http.client.HTTPException) as exc:
            if not self.wfile.closed:
                try:
                    self._reply(502, {"error": f"upstream unreachable: {type(exc).__name__}"})
                except OSError:
                    pass
        finally:
            conn.close()

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = _forward


class BudgetProxy(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, port: int = 0, *, upstream: str = DEFAULT_UPSTREAM, max_calls: int = 30,
                 max_output_tokens: int = 2048, count_file: str | None = None) -> None:
        super().__init__(("127.0.0.1", port), _Handler)
        self.upstream = urlsplit(upstream)
        self.budget = Budget(max_calls, max_output_tokens, count_file)

    @property
    def base_url(self) -> str:
        """The value for GEMINI_BASE_URL."""
        return f"http://127.0.0.1:{self.server_port}{HOST_PREFIX}"

    def start(self) -> "BudgetProxy":
        threading.Thread(target=self.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        return self

    def stop(self) -> None:
        self.shutdown()
        self.server_close()


def summary_markdown(stats: dict[str, int]) -> str:
    return (f"Gemini calls through the budget proxy: **{stats['count']}** of {stats['max_calls']} allowed, "
            f"{stats['rejected']} rejected with 429, output capped at {stats['max_output_tokens']} tokens per call.\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=8700)
    parser.add_argument("--upstream", default=DEFAULT_UPSTREAM)
    parser.add_argument("--count-file")
    args = parser.parse_args()
    proxy = BudgetProxy(
        args.port, upstream=args.upstream, count_file=args.count_file,
        max_calls=int(os.environ.get("MAX_GEMINI_CALLS", "30")),
        max_output_tokens=int(os.environ.get("MAX_OUTPUT_TOKENS", "2048")))
    print(proxy.base_url, flush=True)
    try:
        proxy.serve_forever()
    finally:
        summary = os.environ.get("GITHUB_STEP_SUMMARY")
        text = summary_markdown(proxy.budget.as_dict())
        if summary:
            with open(summary, "a", encoding="utf-8") as handle:
                handle.write(text)
        print(text)


if __name__ == "__main__":
    main()
