"""What the relay reports for an engine run: the result, the engine's error, and progress while it runs.

The engine is the scripted fake from support.py, reached through the real EngineClient over a mock
transport, so the run path under test is the one the companion uses.
"""

import json

import httpx

from companion.engine import EngineClient
from companion.errors import QueueError
from companion.queue import COMPLETED, FAILED, HANDED_OVER, STOPPED, LocalFileTaskQueue, SupabaseTaskQueue
from companion.redact import register_secret
from companion.relay import TaskRelay
from support import make_harness, status_of, terminal_event


def test_a_completed_run_reports_the_engine_output_as_its_result(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1", prompt="summarise the file")
    h.relay.poll_once()
    h.engine.script("run-1", [terminal_event("run.completed", seq=2) | {"output": "Here is the summary."}])

    h.relay.pump()

    assert h.engine.started[0]["input"] == "summarise the file", "the run goes through the engine client's /v1/runs"
    assert h.engine.started[0]["idempotency"] == "companion-t1"
    assert status_of(h.queue, "t1") == COMPLETED
    assert h.queue.reason_of("t1") == "Here is the summary."


def test_a_failed_run_reports_the_engine_error(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [{"event": "run.failed", "seq": 2, "error": "the model rejected the request"}])

    h.relay.pump()

    assert status_of(h.queue, "t1") == FAILED
    assert h.queue.reason_of("t1") == "the model rejected the request"


def test_an_interrupted_run_reports_its_error(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [{"event": "run.interrupted", "seq": 2, "error": "Gateway shutdown interrupted the run."}])

    h.relay.pump()

    assert status_of(h.queue, "t1") == FAILED
    assert h.queue.reason_of("t1") == "Gateway shutdown interrupted the run."


def test_an_engine_that_refuses_the_start_reports_the_status_as_the_error(state_dir):
    h = make_harness(state_dir)
    h.engine.start_status = 500
    h.add_task("t1")

    h.relay.poll_once()

    assert status_of(h.queue, "t1") == FAILED
    assert h.queue.reason_of("t1") == "start run failed (HTTP 500)"


def test_tool_steps_show_as_progress_while_the_run_is_going(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    seen: list[tuple[str, ...]] = []

    h.engine.script(
        "run-1",
        [
            {"event": "tool.started", "seq": 1, "tool": "web_search", "preview": "ocade docs"},
            lambda: seen.append(h.relay.active_progress()),
            {"event": "message.delta", "seq": 2, "delta": "every token"},
            lambda: seen.append(h.relay.active_progress()),
            {"event": "tool.completed", "seq": 3, "tool": "web_search", "error": False},
            lambda: seen.append(h.relay.active_progress()),
            terminal_event("run.completed", seq=4) | {"output": "done"},
        ],
    )
    h.relay.pump()

    assert seen == [("using web_search",), ("using web_search",), ("web_search finished",)], (
        "token deltas are not progress; the tool line stays until the next step")
    assert h.relay.active_progress() == ()


def test_a_failed_tool_step_says_so(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    seen: list[tuple[str, ...]] = []
    h.engine.script("run-1", [
        {"event": "tool.completed", "seq": 1, "tool": "shell", "error": True},
        lambda: seen.append(h.relay.active_progress()),
        terminal_event("run.failed", seq=2) | {"error": "tool failed"},
    ])

    h.relay.pump()

    assert seen == [("shell failed",)]


def test_a_killed_run_reports_no_result_even_if_the_engine_finishes(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()

    def kill_now():
        h.kill.engage()
        h.relay.kill()

    h.engine.script("run-1", [
        kill_now,
        {"event": "tool.started", "seq": 2, "tool": "web_search"},
        terminal_event("run.completed", seq=3) | {"output": "late answer"},
    ])
    h.relay.pump()

    assert status_of(h.queue, "t1") == STOPPED
    assert h.queue.reason_of("t1") != "late answer"
    assert h.relay.active_progress() == ()


def test_result_and_error_text_is_redacted_and_capped_before_it_is_stored(state_dir):
    register_secret("engine-secret-value-for-reporting")
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    long_output = "token engine-secret-value-for-reporting " + "x" * 2000  # the secret sits inside the kept part
    h.engine.script("run-1", [terminal_event("run.completed", seq=2) | {"output": long_output}])

    h.relay.pump()

    reason = h.queue.reason_of("t1")
    assert reason.startswith("token [redacted] ")
    assert "engine-secret-value-for-reporting" not in reason
    assert len(reason) <= 500
    assert reason.endswith("...")


def test_progress_reaches_the_queue_in_order_with_a_monotonic_seq(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [
        {"event": "tool.started", "seq": 1, "tool": "web_search"},
        {"event": "message.interim", "seq": 2, "text": "Found 2 sources."},
        {"event": "tool.completed", "seq": 3, "tool": "web_search", "error": False},
        terminal_event("run.completed", seq=4) | {"output": "done"},
    ])

    h.relay.pump()

    assert [(e["seq"], e["kind"], e["text"]) for e in h.queue.events_of("t1")] == [
        (1, "status", "run started"),
        (2, "tool", "using web_search"),
        (3, "message", "Found 2 sources."),
        (4, "tool", "web_search finished"),
    ]
    assert status_of(h.queue, "t1") == COMPLETED


def test_progress_text_is_redacted_and_capped_at_500_on_the_wire_and_200_in_the_tray(state_dir):
    register_secret("engine-secret-value-for-progress")
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    seen: list[tuple[str, ...]] = []
    long_text = "engine-secret-value-for-progress " + "y" * 1000
    h.engine.script("run-1", [
        {"event": "message.interim", "seq": 1, "text": long_text},
        lambda: seen.append(h.relay.active_progress()),
        terminal_event("run.completed", seq=2) | {"output": "done"},
    ])

    h.relay.pump()

    wire = h.queue.events_of("t1")[1]["text"]
    assert wire.startswith("[redacted] ")
    assert "engine-secret-value-for-progress" not in wire
    assert len(wire) == 500
    assert wire.endswith("...")
    assert len(seen[0][0]) <= 200, "the tray keeps its shorter line"


def test_a_refused_or_lost_progress_event_never_fails_the_run(state_dir):
    class RefusingQueue(LocalFileTaskQueue):
        def progress(self, task_id, seq, kind, text):
            raise QueueError("progress failed (HTTP 500)")

    class LosingQueue(LocalFileTaskQueue):
        def progress(self, task_id, seq, kind, text):
            raise httpx.ConnectError("connection reset")

    for queue_class in (RefusingQueue, LosingQueue):
        directory = state_dir / queue_class.__name__
        directory.mkdir(parents=True)
        h = make_harness(directory, queue=queue_class(directory / "tasks.json"))
        h.add_task("t1")
        h.relay.poll_once()
        h.engine.script("run-1", [
            {"event": "tool.started", "seq": 1, "tool": "web_search"},
            terminal_event("run.completed", seq=2) | {"output": "answer"},
        ])

        h.relay.pump()

        assert status_of(h.queue, "t1") == COMPLETED, queue_class.__name__
        assert h.queue.reason_of("t1") == "answer"


def test_no_progress_is_sent_once_a_local_take_over_has_decided_the_task(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [
        {"event": "tool.started", "seq": 1, "tool": "web_search"},
        lambda: h.relay.take_over("t1"),
        {"event": "tool.completed", "seq": 2, "tool": "web_search", "error": False},
        terminal_event("run.completed", seq=3) | {"output": "late answer"},
    ])

    h.relay.pump()

    assert [e["text"] for e in h.queue.events_of("t1")] == ["run started", "using web_search"]
    assert status_of(h.queue, "t1") == HANDED_OVER


def test_a_cancel_seen_through_progress_stops_the_run_and_keeps_the_remote_status(state_dir):
    """The web cancels mid-run. The next progress event answers status_locked, which must stop the engine run."""
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [
        {"event": "tool.started", "seq": 1, "tool": "web_search"},
        lambda: h.queue.report("t1", STOPPED, "cancelled on the web"),
        {"event": "tool.completed", "seq": 2, "tool": "web_search", "error": False},
        terminal_event("run.completed", seq=3) | {"output": "late answer"},
    ])

    h.relay.pump()

    assert h.engine.stopped == ["run-1"]
    assert status_of(h.queue, "t1") == STOPPED
    assert h.queue.reason_of("t1") == "cancelled on the web"
    assert h.relay.active_task_ids() == ()


def test_progress_reaches_the_website_through_the_supabase_queue(state_dir):
    """The companion's real HTTP queue over a mock transport: what the edge function receives."""
    h = make_harness(state_dir)
    website = FakeWebsite()
    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk-test", device_token="device-token-abcdefgh",
        http=httpx.Client(transport=httpx.MockTransport(website.handler)))
    relay = TaskRelay(
        queue=queue,
        engine=EngineClient(base_url="https://engine.test", api_key=h.engine.key,
                            http=httpx.Client(transport=httpx.MockTransport(h.engine.handler))),
        gate=h.gate, sleep=lambda _: None)
    h.engine.script("run-1", [
        {"event": "tool.started", "seq": 1, "tool": "web_search"},
        {"event": "message.interim", "seq": 2, "text": "Found 2 sources."},
        terminal_event("run.completed", seq=3) | {"output": "answer"},
    ])

    relay.poll_once()
    relay.pump()

    assert [(p["seq"], p["kind"], p["text"]) for p in website.progress] == [
        (1, "status", "run started"),
        (2, "tool", "using web_search"),
        (3, "message", "Found 2 sources."),
    ]
    assert {p["task_id"] for p in website.progress} == {"t1"}
    assert website.progress_auth == {"Bearer device-token-abcdefgh"}
    assert website.reports[-1] == {"status": "completed", "reason": "answer"}


class FakeWebsite:
    """What ocade-device-tasks answers for one queued task, recording what the companion sends."""

    def __init__(self) -> None:
        self.claimed = False
        self.progress: list[dict] = []
        self.progress_auth: set[str] = set()
        self.reports: list[dict] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/progress"):
            self.progress_auth.add(request.headers["authorization"])
            body = json.loads(request.content)
            self.progress.append(body)
            return httpx.Response(200, json={"seq": body["seq"], "duplicate": False})
        if path.endswith("/claim"):
            self.claimed = True
            return httpx.Response(200, json={"claimed": True})
        if request.method == "PATCH":
            body = json.loads(request.content)
            self.reports.append(body)
            return httpx.Response(200, json={"status": body["status"]})
        if path.endswith("/tasks"):
            tasks = [] if self.claimed else [
                {"id": "t1", "capability": "chat.run", "prompt": "hi", "created_at": "2026-12-09T00:00:00Z"}]
            return httpx.Response(200, json={"tasks": tasks})
        return httpx.Response(404, json={"error": "not_found"})
