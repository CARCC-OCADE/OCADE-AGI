"""The tiny engine against the companion's EngineClient."""

import httpx
import pytest

from companion.engine import EngineClient
from tiny_engine import TinyEngine

KEY = "k" * 32


@pytest.fixture
def engine():
    server = TinyEngine(0, KEY).start()
    yield server
    server.stop()


@pytest.fixture
def client(engine):
    with httpx.Client(timeout=5.0, trust_env=False) as http:
        yield EngineClient(base_url=engine.url, api_key=KEY, http=http)


def test_health_needs_the_key(engine):
    with httpx.Client(trust_env=False) as http:
        assert EngineClient(base_url=engine.url, api_key=KEY, http=http).health() is True
        assert EngineClient(base_url=engine.url, api_key="wrong", http=http).health() is False


def test_plain_run_completes(client):
    run_id = client.start_run("hello", idempotency_key="a")
    assert client.start_run("hello", idempotency_key="a") == run_id
    events = [e["event"] for e in client.stream_events(run_id)]
    assert events == ["run.started", "run.completed"]
    assert client.stop_run(run_id) is False  # ended: 409


def test_resume_after_last_seq(client):
    run_id = client.start_run("hello", idempotency_key="b")
    list(client.stream_events(run_id))
    assert [e["event"] for e in client.stream_events(run_id, last_seq=0)] == ["run.completed"]


def test_approval_once_completes_and_deny_fails(client):
    for choice, last in (("once", "run.completed"), ("deny", "run.failed")):
        run_id = client.start_run(f"NEEDS_APPROVAL {choice}", idempotency_key=choice)
        seen = []
        for event in client.stream_events(run_id):
            seen.append(event["event"])
            if event["event"] == "approval.request":
                assert client.respond_approval(run_id, event["request_id"], choice) is True
        assert seen[-1] == last
        assert client.respond_approval(run_id, None, "once") is False


def test_stop_cancels_a_slow_run(client):
    run_id = client.start_run("SLOW", idempotency_key="s")
    first = next(iter(client.stream_events(run_id)))
    assert first["event"] == "run.started"
    assert client.stop_run(run_id) is True
    assert [e["event"] for e in client.stream_events(run_id, last_seq=0)] == ["run.cancelled"]
