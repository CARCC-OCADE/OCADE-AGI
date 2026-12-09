"""The relay driven through the contract fake: the queue speaks HTTP, the engine is the scripted fake.

These cover the places where a local decision (STOP, a failed report) has to stay true against what
the server records, so they run the real ``SupabaseTaskQueue`` against ``FakeCloud``.
"""

import threading

import httpx
import pytest

from companion.engine import EngineClient
from companion.permissions import CapabilityPolicy, KillSwitch, PermissionGate
from companion.queue import SupabaseTaskQueue
from companion.relay import TaskRelay
from fake_cloud import PUBLISHABLE_KEY, FakeCloud, cloud, pair_device  # cloud: fixture
from support import ENGINE_KEY, FakeEngine, terminal_event


def _relay(cloud: FakeCloud, token: str, state_dir, engine_handler, *, capabilities=frozenset({"chat.run"})):
    http = httpx.Client(trust_env=False, timeout=5.0)
    queue = SupabaseTaskQueue(
        base_url=cloud.base_url, publishable_key=PUBLISHABLE_KEY, device_token=token, http=http)
    engine_http = httpx.Client(transport=httpx.MockTransport(engine_handler))
    engine = EngineClient(base_url="http://engine.test", api_key=ENGINE_KEY, http=engine_http)
    gate = PermissionGate(CapabilityPolicy(capabilities), KillSwitch(state_dir))
    return TaskRelay(queue=queue, engine=engine, gate=gate, sleep=lambda _s: None, poll_seconds=0.0)


def test_a_task_outside_the_allowlist_is_denied_on_the_server(cloud, state_dir):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "shell.exec", "rm -rf /")
    engine = FakeEngine()
    relay = _relay(cloud, token, state_dir, engine.handler)

    relay.poll_once()

    assert cloud.status(task_id) == "denied"
    assert cloud.tasks[task_id].reason == "capability_not_allowed"
    assert engine.started == [], "a denied task must never reach the engine"


def test_an_allowed_task_runs_and_reports_completed_over_http(cloud, state_dir):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    engine = FakeEngine()
    engine.script("run-1", [terminal_event("run.completed", seq=1)])
    relay = _relay(cloud, token, state_dir, engine.handler)

    relay.step()

    assert [e["input"] for e in engine.started] == ["hello"]
    assert cloud.status(task_id) == "completed"
    assert relay.active_task_ids() == ()


def test_stop_while_the_engine_is_still_starting_the_run_still_stops_it(cloud, state_dir):
    """STOP can arrive while start_run is in flight. The run must not survive it."""
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello", task_id="t1")
    engine = FakeEngine()
    entered, release = threading.Event(), threading.Event()

    def blocking_start(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/v1/runs":
            entered.set()
            assert release.wait(5), "test did not release the start"
        return engine.handler(request)

    relay = _relay(cloud, token, state_dir, blocking_start)
    worker = threading.Thread(target=relay.poll_once, daemon=True)
    worker.start()
    assert entered.wait(5), "the run never started"

    relay.stop()  # nothing is active yet, so this only sets the halt
    release.set()
    worker.join(5)

    assert engine.stopped == ["run-1"], "the engine run started after STOP must be stopped"
    assert cloud.status(task_id) == "stopped"
    assert relay.active_task_ids() == ()


def test_a_failed_running_report_does_not_orphan_the_engine_run(cloud, state_dir):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    engine = FakeEngine()
    relay = _relay(cloud, token, state_dir, engine.handler)
    cloud.fail_next_patch = 500  # the claimed -> running report fails once

    relay.poll_once()  # must not raise, and must not leave an untracked run behind

    assert engine.stopped == ["run-1"], "an engine run the relay cannot track must be stopped"
    assert cloud.status(task_id) == "failed"
    assert relay.active_task_ids() == ()


def test_a_revoked_device_token_stops_claims_with_a_pair_again_error(cloud, state_dir):
    device_id, token = pair_device(cloud)
    cloud.add_task(device_id, "chat.run", "hello")
    engine = FakeEngine()
    relay = _relay(cloud, token, state_dir, engine.handler)
    cloud.revoke_all_tokens()

    relay.step()  # a transport-level retry, not an exception escaping the relay

    assert engine.started == []
    assert relay.active_task_ids() == ()
