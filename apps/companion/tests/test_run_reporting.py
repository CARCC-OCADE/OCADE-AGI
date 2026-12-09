"""What the relay reports for an engine run: the result, the engine's error, and progress while it runs.

The engine is the scripted fake from support.py, reached through the real EngineClient over a mock
transport, so the run path under test is the one the companion uses.
"""

from companion.queue import COMPLETED, FAILED, STOPPED
from companion.redact import register_secret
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
