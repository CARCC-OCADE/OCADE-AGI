"""The stub server against the companion's own PairingClient and SupabaseTaskQueue."""

import httpx
import pytest

from companion.errors import PairingRejected, StatusLocked
from companion.pairing import PairingClient
from companion.queue import SupabaseTaskQueue
from stub_server import PUBLISHABLE_KEY, StubServer


@pytest.fixture
def stub():
    server = StubServer(0).start()
    yield server
    server.stop()


@pytest.fixture
def http():
    with httpx.Client(timeout=5.0, trust_env=False) as client:
        yield client


def _pair(stub, http, code="123456"):
    stub.state.issue_code(code)
    client = PairingClient(base_url=stub.url, publishable_key=PUBLISHABLE_KEY, http=http,
                           device_name="t", platform="linux")
    return client.pair(code)


def test_pair_returns_device_and_token(stub, http):
    paired = _pair(stub, http)
    assert paired.device_id.startswith("dev-") and len(paired.token) > 20


def test_code_is_single_use_and_unknown_code_refused(stub, http):
    _pair(stub, http)
    client = PairingClient(base_url=stub.url, publishable_key=PUBLISHABLE_KEY, http=http,
                           device_name="t", platform="linux")
    with pytest.raises(PairingRejected):
        client.pair("123456")
    with pytest.raises(PairingRejected):
        client.pair("999999")


def test_wrong_apikey_refused(stub, http):
    stub.state.issue_code("123456")
    client = PairingClient(base_url=stub.url, publishable_key="nope", http=http, device_name="t", platform="linux")
    with pytest.raises(PairingRejected):
        client.pair("123456")


def _queue(stub, http, token):
    return SupabaseTaskQueue(base_url=stub.url, publishable_key=PUBLISHABLE_KEY, device_token=token, http=http)


def test_task_lifecycle_through_the_real_queue_client(stub, http):
    queue = _queue(stub, http, _pair(stub, http).token)
    first = stub.state.add_task("chat.run", "one")
    stub.state.add_task("chat.run", "two")
    assert [t.prompt for t in queue.list_queued()] == ["one", "two"]
    assert queue.claim(first) is True
    assert queue.claim(first) is False  # 409: already claimed
    queue.report(first, "running")
    queue.report(first, "completed", "run.completed")
    assert stub.state.status(first) == "completed"
    assert [t.prompt for t in queue.list_queued()] == ["two"]
    assert stub.state.snapshot()[0]["history"] == ["queued", "claimed", "running", "completed"]


def test_sticky_status_locks(stub, http):
    queue = _queue(stub, http, _pair(stub, http).token)
    tid = stub.state.add_task("chat.run", "x")
    queue.claim(tid)
    queue.report(tid, "running")
    queue.report(tid, "stopped", "stopped from the companion")
    with pytest.raises(StatusLocked):
        queue.report(tid, "completed")


def test_queued_task_can_be_denied_and_invalid_transition_refused(stub, http):
    queue = _queue(stub, http, _pair(stub, http).token)
    tid = stub.state.add_task("shell.exec", "x")
    queue.report(tid, "denied", "capability_not_allowed")
    assert stub.state.status(tid) == "denied"
    other = stub.state.add_task("chat.run", "y")
    with pytest.raises(Exception):
        queue.report(other, "completed")  # queued -> completed is not allowed


def test_bad_token_is_401(stub, http):
    _pair(stub, http)
    from companion.errors import QueueError
    with pytest.raises(QueueError, match="401"):
        _queue(stub, http, "not-a-token").list_queued()
