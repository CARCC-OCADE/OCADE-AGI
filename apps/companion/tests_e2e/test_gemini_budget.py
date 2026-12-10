"""The budget proxy against a local fake upstream (no network, no key)."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest

from gemini_budget import BudgetProxy, clamp_output_tokens, summary_markdown


class _Upstream(BaseHTTPRequestHandler):
    seen: list[dict] = []

    def log_message(self, *a):
        return

    def _handle(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length)) if length else None
        _Upstream.seen.append({"path": self.path, "key": self.headers.get("x-goog-api-key"), "body": body})
        if "stream" in self.path:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for part in (b"data: one\n\n", b"data: two\n\n"):
                self.wfile.write(part)
                self.wfile.flush()
            return
        data = json.dumps({"ok": True}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = _handle


@pytest.fixture
def upstream():
    _Upstream.seen = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), _Upstream)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    server.server_close()


def _proxy(upstream, **kw):
    return BudgetProxy(0, upstream=upstream, **kw).start()


def test_forwards_path_key_and_clamps_output(upstream, tmp_path):
    count_file = tmp_path / "count.json"
    proxy = _proxy(upstream, max_calls=5, max_output_tokens=100, count_file=str(count_file))
    try:
        url = proxy.base_url + "/v1beta/models/m:generateContent"
        r = httpx.post(url, json={"contents": [], "generationConfig": {"maxOutputTokens": 65535}},
                       headers={"x-goog-api-key": "SECRET-KEY"}, trust_env=False)
        assert r.status_code == 200 and r.json() == {"ok": True}
        seen = _Upstream.seen[0]
        assert seen["path"] == "/v1beta/models/m:generateContent"  # host prefix stripped
        assert seen["key"] == "SECRET-KEY"
        assert seen["body"]["generationConfig"]["maxOutputTokens"] == 100
        assert json.loads(count_file.read_text())["count"] == 1
    finally:
        proxy.stop()


def test_429_after_the_limit_and_upstream_not_called(upstream):
    proxy = _proxy(upstream, max_calls=2)
    try:
        url = proxy.base_url + "/v1beta/models/m:generateContent"
        codes = [httpx.post(url, json={"contents": []}, trust_env=False).status_code for _ in range(4)]
        assert codes == [200, 200, 429, 429]
        assert len(_Upstream.seen) == 2
        stats = httpx.get(f"http://127.0.0.1:{proxy.server_port}/_budget", trust_env=False).json()
        assert stats["count"] == 2 and stats["rejected"] == 2
        assert "2** of 2" in summary_markdown(stats)
    finally:
        proxy.stop()


def test_streams_event_stream_through(upstream):
    proxy = _proxy(upstream)
    try:
        with httpx.stream("POST", proxy.base_url + "/v1beta/models/m:streamGenerateContent?alt=sse",
                          json={"contents": []}, trust_env=False) as r:
            assert r.status_code == 200
            assert "".join(r.iter_text()) == "data: one\n\ndata: two\n\n"
    finally:
        proxy.stop()


def test_unreachable_upstream_is_502():
    proxy = BudgetProxy(0, upstream="http://127.0.0.1:1").start()
    try:
        r = httpx.post(proxy.base_url + "/x", json={}, trust_env=False)
        assert r.status_code == 502
    finally:
        proxy.stop()


@pytest.mark.parametrize("body,expected", [
    ({"generationConfig": {"maxOutputTokens": 10}}, {"generationConfig": {"maxOutputTokens": 10}}),
    ({"generation_config": {"max_output_tokens": 9999}}, {"generation_config": {"max_output_tokens": 50}}),
    ({"generationConfig": {}}, {"generationConfig": {"maxOutputTokens": 50}}),
    ({"contents": []}, {"contents": [], "generationConfig": {"maxOutputTokens": 50}}),
    ({"max_tokens": 9999}, {"max_tokens": 50}),
    ([1], [1]),
])
def test_clamp(body, expected):
    assert clamp_output_tokens(body, 50) == expected
