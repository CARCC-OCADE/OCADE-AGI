"""Task queue backends and the engine client: status rules, auth placement, approval choices."""

import json

import httpx
import pytest

from companion.engine import EngineClient
from companion.errors import EngineError, QueueError, StatusLocked
from companion.queue import COMPLETED, HANDED_OVER, RUNNING, STOPPED, LocalFileTaskQueue, SupabaseTaskQueue, Task
from support import ENGINE_KEY, FakeEngine


def test_local_queue_follows_the_status_machine(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")

    assert [t.id for t in queue.list_queued()] == ["t1"]
    assert queue.claim("t1") is True
    assert queue.claim("t1") is False, "a claimed task cannot be claimed again"
    queue.report("t1", RUNNING)
    queue.report("t1", COMPLETED)
    assert queue.status_of("t1") == COMPLETED
    with pytest.raises(QueueError):
        queue.report("t1", RUNNING)


def test_local_queue_refuses_an_invalid_transition(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")
    with pytest.raises(QueueError):
        queue.report("t1", COMPLETED)  # skips claimed and running


def test_sticky_statuses_refuse_any_later_change(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")
    queue.claim("t1")
    queue.report("t1", RUNNING)
    queue.report("t1", HANDED_OVER, "taken over")
    with pytest.raises(StatusLocked):
        queue.report("t1", COMPLETED)
    assert queue.status_of("t1") == HANDED_OVER


def test_unknown_status_is_refused(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")
    with pytest.raises(QueueError):
        queue.report("t1", "exploded")


def test_a_malformed_task_record_is_a_queue_error():
    with pytest.raises(QueueError):
        Task.from_mapping({"id": "t1", "capability": "", "prompt": "x"})


def test_supabase_queue_sends_the_device_token_only_in_the_header():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"tasks": [{"id": "t1", "capability": "chat.run", "prompt": "hi"}]})

    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk-test", device_token="device-tok-abcdef12",
        http=httpx.Client(transport=httpx.MockTransport(handler)))

    assert [t.id for t in queue.list_queued()] == ["t1"]
    assert seen[0].headers["authorization"] == "Bearer device-tok-abcdef12"
    assert seen[0].headers["apikey"] == "pk-test"
    assert "device-tok" not in str(seen[0].url)


def test_supabase_queue_maps_409s_to_claim_refusal_and_status_locked():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/claim"):
            return httpx.Response(409, json={"claimed": False})
        return httpx.Response(409, json={"error": "status_locked"})

    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk", device_token="tok-abcdefgh",
        http=httpx.Client(transport=httpx.MockTransport(handler)))

    assert queue.claim("t1") is False
    with pytest.raises(StatusLocked):
        queue.report("t1", COMPLETED)


def test_supabase_queue_other_409_is_a_plain_error():
    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk", device_token="tok-abcdefgh",
        http=httpx.Client(transport=httpx.MockTransport(
            lambda r: httpx.Response(409, json={"error": "invalid_transition"}))))
    with pytest.raises(QueueError) as excinfo:
        queue.report("t1", COMPLETED)
    assert not isinstance(excinfo.value, StatusLocked)


def test_an_undecodable_event_frame_is_skipped_not_fatal():
    from companion.engine import _parse_sse

    lines = ['data: {not json', '', 'data: ["a list"]', '', 'data: {"event": "run.completed", "seq": 2}', '']
    assert list(_parse_sse(iter(lines))) == [{"event": "run.completed", "seq": 2}]


def test_approval_choice_is_limited_to_once_and_deny():
    engine = FakeEngine()
    client = EngineClient(
        base_url="https://engine.test", api_key=ENGINE_KEY,
        http=httpx.Client(transport=httpx.MockTransport(engine.handler)))

    with pytest.raises(ValueError):
        client.respond_approval("run-1", "req-1", "session")  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        client.respond_approval("run-1", "req-1", "always")  # type: ignore[arg-type]
    assert engine.requests == [], "a refused choice is never sent"

    assert client.respond_approval("run-1", "req-1", "once") is True
    assert engine.approvals == [{"run_id": "run-1", "choice": "once", "request_id": "req-1"}]


def test_the_engine_key_is_only_in_the_authorization_header():
    engine = FakeEngine()
    client = EngineClient(
        base_url="https://engine.test", api_key=ENGINE_KEY,
        http=httpx.Client(transport=httpx.MockTransport(engine.handler)))
    client.health()
    client.start_run("hello", idempotency_key="companion-t1")
    client.stop_run("run-1")
    for request in engine.requests:
        assert ENGINE_KEY not in str(request.url)
        assert request.headers["authorization"] == f"Bearer {ENGINE_KEY}"
    assert engine.started[0]["idempotency"] == "companion-t1"


def test_an_engine_that_refuses_the_key_is_an_error_not_a_success():
    client = EngineClient(
        base_url="https://engine.test", api_key="wrong-key-value-0000",
        http=httpx.Client(transport=httpx.MockTransport(FakeEngine().handler)))
    with pytest.raises(EngineError):
        client.start_run("hello", idempotency_key="companion-t1")


def test_stop_of_a_finished_run_is_reported_as_not_active():
    client = EngineClient(
        base_url="https://engine.test", api_key=ENGINE_KEY,
        http=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(409, json={}))))
    assert client.stop_run("run-1") is False


def test_local_progress_is_append_only_idempotent_and_monotonic(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")
    with pytest.raises(QueueError):
        queue.progress("t1", 1, "tool", "too early")  # queued: progress is refused
    queue.claim("t1")
    queue.report("t1", RUNNING)

    queue.progress("t1", 1, "status", "run started")
    queue.progress("t1", 1, "status", "run started")  # a retry of the same event is a no-op
    queue.progress("t1", 3, "tool", "using web_search")  # gaps are allowed
    with pytest.raises(QueueError):
        queue.progress("t1", 1, "status", "rewritten")  # same seq, different event
    with pytest.raises(QueueError):
        queue.progress("t1", 2, "tool", "late")  # below the highest seq
    with pytest.raises(QueueError):
        queue.progress("t1", 4, "shell", "unknown kind")
    with pytest.raises(QueueError):
        queue.progress("t1", 4, "tool", "")
    with pytest.raises(QueueError):
        queue.progress("t1", 4, "tool", "x" * 2001)
    with pytest.raises(QueueError):
        queue.progress("t1", 0, "tool", "seq below one")

    assert queue.events_of("t1") == [
        {"task_id": "t1", "seq": 1, "kind": "status", "text": "run started"},
        {"task_id": "t1", "seq": 3, "kind": "tool", "text": "using web_search"},
    ]


def test_local_progress_refuses_sticky_and_terminal_tasks(state_dir):
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")
    queue.claim("t1")
    queue.report("t1", RUNNING)
    queue.report("t1", STOPPED, "stopped from the companion")
    with pytest.raises(StatusLocked):
        queue.progress("t1", 1, "tool", "after stop")

    queue.add_task("t2", "chat.run", "hi")
    queue.claim("t2")
    queue.report("t2", RUNNING)
    queue.report("t2", COMPLETED)
    with pytest.raises(QueueError):
        queue.progress("t2", 1, "tool", "after completion")


def test_supabase_progress_posts_the_event_with_the_device_token_in_the_header_only():
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"seq": 2, "duplicate": False})

    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk-test", device_token="device-tok-abcdef12",
        http=httpx.Client(transport=httpx.MockTransport(handler)))
    queue.progress("t1", 2, "message", "Found 2 sources.")

    request = seen[0]
    assert request.method == "POST"
    assert request.url.path == "/functions/v1/ocade-device-tasks/progress"
    assert json.loads(request.content) == {"task_id": "t1", "seq": 2, "kind": "message", "text": "Found 2 sources."}
    assert request.headers["authorization"] == "Bearer device-tok-abcdef12"
    assert "device-tok" not in str(request.url)


def test_supabase_progress_maps_status_locked_and_refusals():
    answers = iter([
        httpx.Response(409, json={"error": "status_locked"}),
        httpx.Response(409, json={"error": "seq_conflict"}),
    ])
    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk", device_token="tok-abcdefgh",
        http=httpx.Client(transport=httpx.MockTransport(lambda r: next(answers))))

    with pytest.raises(StatusLocked):
        queue.progress("t1", 1, "tool", "x")
    with pytest.raises(QueueError, match="HTTP 409"):
        queue.progress("t1", 1, "tool", "x")


def test_supabase_progress_refuses_a_bad_event_before_any_request():
    seen: list[httpx.Request] = []
    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk", device_token="tok-abcdefgh",
        http=httpx.Client(transport=httpx.MockTransport(lambda r: seen.append(r) or httpx.Response(200, json={}))))

    with pytest.raises(QueueError):
        queue.progress("t1", 1, "tool", "x" * 2001)
    with pytest.raises(QueueError):
        queue.progress("t1", 1, "shell", "x")
    assert seen == []
