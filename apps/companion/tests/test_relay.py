"""Relay behaviour: STOP, Take Over, pause, permission denials, and reconnects.

Event scripts run inside the stream (see support.py), so a test can call the relay while a run is
being followed, the way a tray click would.
"""

import threading

import httpx
import pytest

from companion.errors import StatusLocked
from companion.permissions import ApprovalRequest, KillSwitch
from companion.queue import COMPLETED, DENIED, HANDED_OVER, RUNNING, STOPPED, LocalFileTaskQueue
from support import DROP, approval_event, make_harness, status_of, terminal_event


def test_stop_halts_the_run_and_refuses_new_claims(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    assert h.engine.started[0]["run_id"] == "run-1"

    h.relay.stop()

    assert h.engine.stopped == ["run-1"]
    assert status_of(h.queue, "t1") == STOPPED
    h.add_task("t2")
    h.relay.step()
    assert len(h.engine.started) == 1, "a halted relay must not start another run"
    assert status_of(h.queue, "t2") == "queued"


def test_stop_still_halts_when_the_engine_is_unreachable(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.down = True

    h.relay.stop()

    assert h.relay.halted
    assert status_of(h.queue, "t1") == STOPPED
    assert h.relay.active_task_ids() == ()


def test_stop_is_sticky_until_resume(state_dir):
    h = make_harness(state_dir)
    h.relay.stop()
    h.add_task("t1")
    h.relay.poll_once()
    assert h.engine.started == []
    h.relay.resume()
    h.relay.poll_once()
    assert len(h.engine.started) == 1


def test_a_failed_stop_is_retried_with_backoff_until_the_engine_confirms(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.stop_failures = 2

    h.relay.stop()
    assert h.engine.stop_attempts == 1, "the first stop attempt happens at once, on the caller's thread"

    h.relay.step()  # second attempt fails: the relay waits, then tries again
    assert h.sleeps == [1.0]
    h.relay.step()  # third attempt is confirmed

    assert h.engine.stop_attempts == 3
    assert h.engine.stopped == ["run-1"]
    assert h.sleeps == [1.0], "no wait once the engine has confirmed the stop"
    assert h.relay.detached_task_ids() == ()


def test_a_stop_the_engine_never_confirms_stays_listed_until_kill_confirms_it(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.stop_failures = 100

    h.relay.stop()
    assert status_of(h.queue, "t1") == STOPPED, "the local decision holds even when the engine is silent"
    assert h.relay.detached_task_ids() == ("t1",)
    assert h.relay.active_task_ids() == ()

    h.engine.stop_failures = 0
    h.relay.kill()

    assert h.engine.stopped == ["run-1"]
    assert h.relay.detached_task_ids() == ()


def test_a_stop_that_lands_while_the_run_is_starting_stops_that_run(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    real_start = h.engine._start

    def stop_while_the_engine_starts_the_run(request):
        h.relay.stop()  # the tray clicks STOP while start_run is still in flight
        return real_start(request)

    h.engine._start = stop_while_the_engine_starts_the_run

    h.relay.poll_once()

    assert h.engine.stopped == ["run-1"], "a run that started after STOP must be stopped, not followed"
    assert status_of(h.queue, "t1") == STOPPED
    assert h.relay.active_task_ids() == ()


def test_take_over_marks_handed_over_and_stops_the_engine_run(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()

    assert h.relay.take_over("t1") is True

    assert status_of(h.queue, "t1") == HANDED_OVER
    assert h.engine.stopped == ["run-1"]
    assert h.relay.active_task_ids() == ()


def test_a_late_completion_cannot_overwrite_handed_over(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()

    def take_over_mid_stream():
        assert h.relay.take_over("t1") is True

    h.engine.script("run-1", [take_over_mid_stream, terminal_event("run.completed", seq=3)])
    h.relay.pump()

    assert status_of(h.queue, "t1") == HANDED_OVER, "the engine's later completion must be ignored"


def test_the_relay_itself_never_reports_after_a_local_decision(state_dir):
    """A queue that does not enforce stickiness: the relay alone must keep the late completion out."""

    class RecordingQueue(LocalFileTaskQueue):
        def __init__(self, path):
            super().__init__(path)
            self.reports: list[str] = []

        def report(self, task_id, status, reason=""):
            self.reports.append(status)

    queue = RecordingQueue(state_dir / "tasks.json")
    h = make_harness(state_dir, queue=queue)
    h.add_task("t1")
    h.relay.poll_once()

    def take_over_mid_stream():
        h.relay.take_over("t1")

    h.engine.script("run-1", [take_over_mid_stream, terminal_event("run.completed", seq=3)])
    h.relay.pump()

    assert queue.reports == [RUNNING, HANDED_OVER]


def test_a_stop_cannot_be_turned_into_completed_by_the_engine(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()

    def stop_mid_stream():
        h.relay.stop()

    h.engine.script("run-1", [stop_mid_stream, terminal_event("run.cancelled", seq=2)])
    h.relay.pump()

    assert status_of(h.queue, "t1") == STOPPED


def test_pause_withholds_approvals_until_resume(state_dir):
    h = make_harness(state_dir, approved_commands=frozenset({"ls"}))
    h.add_task("t1")
    h.relay.pause()
    h.relay.poll_once()
    seen_while_paused: list[list[dict]] = []

    h.engine.script(
        "run-1",
        [
            approval_event("req-1", seq=1),
            lambda: seen_while_paused.append(list(h.engine.approvals)),
            lambda: h.relay.resume(),
            terminal_event("run.completed", seq=3),
        ],
    )
    h.relay.pump()

    assert seen_while_paused == [[]], "nothing may be sent to the engine while paused"
    assert h.engine.approvals == [{"run_id": "run-1", "request_id": "req-1", "choice": "once"}]
    assert status_of(h.queue, "t1") == COMPLETED


def test_unlisted_capability_is_denied_and_never_started(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1", capability="shell.exec")

    h.relay.poll_once()

    assert status_of(h.queue, "t1") == DENIED
    assert h.engine.started == []
    assert h.queue.list_queued() == []


def test_kill_switch_refuses_new_tasks_and_denies_approvals(state_dir):
    h = make_harness(state_dir)
    h.kill.engage()
    h.add_task("t1")

    h.relay.poll_once()

    assert status_of(h.queue, "t1") == "queued"
    assert h.engine.started == []
    request = ApprovalRequest.from_event(approval_event())
    assert h.gate.approval_choice(capability="chat.run", paused=False, request=request) == "deny"
    assert h.gate.approval_choice(capability="chat.run", paused=True, request=request) == "deny"


def test_kill_switch_denies_an_approval_that_arrives_mid_run(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()

    def engage_now():
        h.kill.engage()

    h.engine.script("run-1", [engage_now, approval_event("req-9", seq=1), terminal_event(seq=2)])
    h.relay.pump()

    assert h.engine.approvals == [{"run_id": "run-1", "request_id": "req-9", "choice": "deny"}]


def test_an_approval_is_denied_when_the_user_approved_no_command(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [approval_event("req-1", seq=1), terminal_event(seq=2)])
    h.relay.pump()
    assert h.engine.approvals == [{"run_id": "run-1", "request_id": "req-1", "choice": "deny"}]


def test_an_approval_for_a_command_the_user_did_not_approve_is_denied(state_dir):
    h = make_harness(state_dir, approved_commands=frozenset({"ls"}))
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [approval_event("req-1", seq=1, command="rm -rf ~"), terminal_event(seq=2)])
    h.relay.pump()
    assert h.engine.approvals == [{"run_id": "run-1", "request_id": "req-1", "choice": "deny"}]


def test_smart_denied_is_denied_even_for_an_approved_command(state_dir):
    h = make_harness(state_dir, approved_commands=frozenset({"ls"}))
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [approval_event("req-1", seq=1, smart_denied=True), terminal_event(seq=2)])
    h.relay.pump()
    assert h.engine.approvals == [{"run_id": "run-1", "request_id": "req-1", "choice": "deny"}]


def test_an_approval_whose_choices_do_not_offer_once_is_denied(state_dir):
    h = make_harness(state_dir, approved_commands=frozenset({"ls"}))
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [approval_event("req-1", seq=1, choices=["deny"]), terminal_event(seq=2)])
    h.relay.pump()
    assert h.engine.approvals == [{"run_id": "run-1", "request_id": "req-1", "choice": "deny"}]


def test_an_approval_without_a_command_or_choices_is_denied(state_dir):
    h = make_harness(state_dir, approved_commands=frozenset({"ls"}))
    h.add_task("t1")
    h.relay.poll_once()
    bare = {"event": "approval.request", "request_id": "req-1", "seq": 1}
    h.engine.script("run-1", [bare, terminal_event(seq=2)])
    h.relay.pump()
    assert h.engine.approvals == [{"run_id": "run-1", "request_id": "req-1", "choice": "deny"}]


def test_approvals_are_only_ever_once_or_deny(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script("run-1", [approval_event("req-1", seq=1), terminal_event(seq=2)])
    h.relay.pump()
    assert {a["choice"] for a in h.engine.approvals} <= {"once", "deny"}


def test_reconnect_after_the_queue_drops(state_dir):
    class FlakyQueue(LocalFileTaskQueue):
        failures = 1

        def list_queued(self):
            if self.failures:
                self.failures -= 1
                raise httpx.ConnectError("network is down")
            return super().list_queued()

    queue = FlakyQueue(state_dir / "tasks.json")
    h = make_harness(state_dir, queue=queue)
    h.add_task("t1")
    h.engine.script("run-1", [terminal_event(seq=1)])

    h.relay.step()  # drop: backs off once and returns
    assert h.sleeps == [1.0]
    assert h.engine.started == []

    h.relay.step()  # reconnected: claims, runs and completes
    assert len(h.engine.started) == 1
    assert status_of(queue, "t1") == COMPLETED


def test_event_stream_resumes_from_the_last_seq_after_a_drop(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.engine.script(
        "run-1",
        [{"event": "message.delta", "seq": 4}, DROP],
        [terminal_event(seq=5)],
    )

    h.relay.pump()

    assert h.sleeps == [1.0], "one backoff wait after the drop"
    assert h.engine.event_ids == ["4"], "the reconnect resumes after the last seq seen"
    assert status_of(h.queue, "t1") == COMPLETED


def test_the_relay_thread_survives_an_unexpected_error(state_dir):
    class BoomOnce(LocalFileTaskQueue):
        calls = 0

        def list_queued(self):
            BoomOnce.calls += 1
            if BoomOnce.calls == 1:
                raise RuntimeError("an unexpected bug")
            return super().list_queued()

    queue = BoomOnce(state_dir / "tasks.json")
    waits: list[float] = []

    def stop_after_a_few_waits(seconds: float) -> None:
        waits.append(seconds)
        if len(waits) >= 3:
            harness.relay.shutdown()

    harness = make_harness(state_dir, queue=queue, sleep=stop_after_a_few_waits)
    harness.relay.run()  # returns only on shutdown; it must not have died on the RuntimeError

    assert BoomOnce.calls >= 2, "the loop went on after the unexpected error"


def test_engine_refusing_to_start_marks_the_task_failed(state_dir):
    h = make_harness(state_dir)
    h.engine.start_status = 500
    h.add_task("t1")
    h.relay.poll_once()
    assert status_of(h.queue, "t1") == "failed"
    assert h.relay.active_task_ids() == ()


def test_sticky_status_error_is_swallowed_by_the_relay(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    h.relay.take_over("t1")
    with pytest.raises(StatusLocked):
        h.queue.report("t1", COMPLETED)
    h.relay._report("t1", COMPLETED)  # must not raise: the relay logs and moves on


def test_kill_switch_during_a_running_task_stops_the_run(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()

    def kill_now():
        h.kill.engage()
        h.relay.kill()

    h.engine.script("run-1", [kill_now, {"event": "message.delta", "seq": 2, "delta": "still going"},
                              terminal_event("run.completed", seq=3)])
    h.relay.pump()

    assert h.engine.stopped == ["run-1"], "the in-flight engine run must be stopped, not only blocked"
    assert status_of(h.queue, "t1") == STOPPED, "a late completion must not overwrite the kill"
    assert h.relay.active_task_ids() == ()


def test_kill_written_by_another_process_stops_the_run_after_the_next_event(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()

    def other_process_kills():
        KillSwitch(state_dir).engage()  # what `ocade-companion kill-switch on` does

    h.engine.script("run-1", [other_process_kills, {"event": "message.delta", "seq": 2}, terminal_event(seq=3)])
    h.relay.pump()

    assert h.engine.stopped == ["run-1"]
    assert status_of(h.queue, "t1") == STOPPED


def test_a_kill_switch_file_stops_a_run_whose_event_stream_is_silent(state_dir):
    h = make_harness(state_dir)
    h.add_task("t1")
    h.relay.poll_once()
    stream_is_open = threading.Event()
    release = threading.Event()

    def stream_goes_quiet():
        stream_is_open.set()
        release.wait(5)  # no event reaches the relay until the test lets the stream go on

    h.engine.script("run-1", [stream_goes_quiet, terminal_event(seq=2)])
    follower = threading.Thread(target=h.relay.pump)
    follower.start()
    try:
        assert stream_is_open.wait(5)
        KillSwitch(state_dir).engage()  # what `ocade-companion kill-switch on` does in another process
        assert h.relay.enforce_kill_switch() is True, "the timer tick must not wait for an event"

        assert h.engine.stopped == ["run-1"]
        assert status_of(h.queue, "t1") == STOPPED
    finally:
        release.set()
        follower.join(5)


def test_kill_drops_held_approvals_for_the_killed_run(state_dir):
    h = make_harness(state_dir, approved_commands=frozenset({"ls"}))
    h.add_task("t1")
    h.relay.poll_once()
    h.relay.pause()

    def kill_while_paused():
        h.relay.kill()

    h.engine.script("run-1", [approval_event("req-1", seq=1), kill_while_paused])
    h.relay.pump()

    assert h.relay.held_approval_count() == 0
    assert h.engine.approvals == [], "nothing may be answered for a killed run"
