"""The sandbox relay forwards only canonical inference API request targets."""

import io

import pytest

from evals.tts_connections_deferral import relay


@pytest.mark.parametrize("target, status", [
    ("/v1/../admin", 403),
    ("/v1/%2e%2e/admin", 403),
    ("/v1/%252e%252e/admin", 403),
    ("/v1/%255c..%255cadmin", 403),
    ("/v1/chat/completions#fragment", 403),
    ("/v1/chat/completions", 200),
    ("/v1/models?limit=2", 200),
])
def test_relay_forwards_only_canonical_api_targets(tmp_path, monkeypatch, target, status):
    requested = []

    class Connection:
        def __init__(self, *args, **kwargs):
            requested.append(args)

        def request(self, *args, **kwargs):
            requested.append(args)

        def getresponse(self):
            return self

        status = 200

        def getheaders(self):
            return []

        def read1(self, size):
            return b""

        def close(self):
            pass

    monkeypatch.setattr(relay, "LOG", str(tmp_path / "relay.jsonl"), raising=False)
    monkeypatch.setattr(relay, "_upstream", lambda: ("inference.example", "fixture-key"))
    monkeypatch.setattr(relay.http.client, "HTTPSConnection", Connection)
    handler = object.__new__(relay.Handler)
    handler.headers = {}
    handler.rfile = io.BytesIO()
    handler.wfile = io.BytesIO()
    handler.path, handler.command = target, "POST"
    statuses = []
    handler.send_error = lambda status, reason: statuses.append(status)
    handler.send_response_only = lambda status: statuses.append(status)
    handler.send_header = lambda *args: None
    handler.end_headers = lambda: None

    handler._relay()

    assert statuses == [status]
    assert requested == ([] if status == 403 else [("inference.example",), ("POST", target)])
