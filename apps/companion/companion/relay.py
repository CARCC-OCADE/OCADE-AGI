"""Task relay: claims queued tasks, runs them on the engine, follows their events, answers approvals.

Threading: ``run()`` executes on a background thread. The controller calls ``pause``, ``resume``,
``stop`` and ``take_over`` from the tray thread. Shared state sits under ``_lock``; engine and queue
HTTP calls are made outside it, so a slow request never blocks a tray click.

Sticky statuses: a task that was stopped or handed over locally gets ``ActiveRun.final`` set before
its status is reported. From then on the relay never reports for that run, so a late
``run.completed`` from the engine cannot overwrite ``handed_over``. The queue enforces the same rule
on its side.
"""

import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

from companion.backoff import Backoff
from companion.engine import EngineClient
from companion.errors import EngineError, QueueError, StatusLocked
from companion.permissions import ApprovalRequest, PermissionGate, Verdict
from companion.queue import (
    COMPLETED, DENIED, FAILED, HANDED_OVER, MAX_PROMPT_CHARS, RUNNING, STOPPED, Task, TaskQueue,
)
from companion.redact import redact

logger = logging.getLogger("ocade.companion.relay")

ENDED_STATUSES = frozenset({COMPLETED, FAILED, DENIED, STOPPED, HANDED_OVER})
# The queue's reason field holds 500 characters (queue.py), so results and errors are clipped to fit.
REASON_LIMIT = 500
# One progress event sent to the queue carries the same cap as a result. The tray shows a shorter line.
EVENT_LIMIT = REASON_LIMIT
PROGRESS_LIMIT = 200
_TOOL_NAME_FALLBACK = "tool"


def _clip(value: object, limit: int = REASON_LIMIT) -> str:
    """Engine text made safe to store and show: registered secrets removed, whitespace trimmed, length capped."""
    if not isinstance(value, str):
        return ""
    text = redact(value).strip()
    return text if len(text) <= limit else text[: limit - 3] + "..."


def _terminal_reason(name: str, event: dict[str, Any]) -> str:
    """The result for a completed run, the engine's error for a failed or cancelled one."""
    if name == "run.completed":
        return _clip(event.get("output")) or "completed"
    return _clip(event.get("error")) or name


def _tool_name(event: dict[str, Any]) -> str:
    return _clip(event.get("tool"), limit=PROGRESS_LIMIT) or _TOOL_NAME_FALLBACK


def _tool_started(event: dict[str, Any]) -> str:
    return f"using {_tool_name(event)}"


def _tool_completed(event: dict[str, Any]) -> str:
    return f"{_tool_name(event)} failed" if event.get("error") is True else f"{_tool_name(event)} finished"


# Engine events shown as progress, with the progress kind each one is sent as. Token deltas and
# reasoning are left out: one per token would be noise.
PROGRESS_EVENTS: dict[str, tuple[str, Callable[[dict[str, Any]], str]]] = {
    "tool.started": ("tool", _tool_started),
    "tool.completed": ("tool", _tool_completed),
    "message.interim": ("message", lambda event: _clip(event.get("text"), limit=EVENT_LIMIT)),
}
RUN_STARTED_TEXT = "run started"

TERMINAL_EVENTS: dict[str, str] = {
    "run.completed": COMPLETED,
    "run.failed": FAILED,
    "run.cancelled": FAILED,
    "run.interrupted": FAILED,
}
MAX_LOST_RUN_ATTEMPTS = 5
KILL_REASON = "kill switch engaged"


@dataclass
class ActiveRun:
    task: Task
    run_id: str | None  # None while the slot is reserved and start_run has not returned yet
    last_seq: int = -1
    final: str | None = field(default=None)  # set once, by a local STOP or Take Over
    progress: str = ""  # the latest step the engine reported; local only, shown in the tray
    event_seq: int = 0  # the last progress seq sent to the queue for this task; monotonic


@dataclass(frozen=True)
class HeldApproval:
    task_id: str
    run_id: str
    request: ApprovalRequest
    capability: str


class TaskRelay:
    def __init__(
        self,
        *,
        queue: TaskQueue,
        engine: EngineClient,
        gate: PermissionGate,
        backoff: Backoff | None = None,
        poll_seconds: float = 5.0,
        sleep: Callable[[float], object] | None = None,
    ) -> None:
        self._queue = queue
        self._engine = engine
        self._gate = gate
        self._backoff = backoff or Backoff()
        self._poll = poll_seconds
        self._shutdown = threading.Event()
        self._sleep = sleep if sleep is not None else self._shutdown.wait
        self._lock = threading.RLock()
        self._paused = False
        self._halted = False
        self._active: dict[str, ActiveRun] = {}
        # Runs whose engine stop was not confirmed: run_id -> task_id. They stay listed as running until a
        # stop is confirmed (409 counts: the engine no longer has the run).
        self._detached: dict[str, str] = {}
        self._stop_backoff = Backoff()
        self._held: list[HeldApproval] = []
        self._finished = 0

    # -- state read by the controller and the tray -----------------------------------------------

    @property
    def paused(self) -> bool:
        with self._lock:
            return self._paused

    @property
    def halted(self) -> bool:
        with self._lock:
            return self._halted

    def active_task_ids(self) -> tuple[str, ...]:
        with self._lock:
            return tuple(self._active)

    def held_approval_count(self) -> int:
        with self._lock:
            return len(self._held)

    def detached_task_ids(self) -> tuple[str, ...]:
        """Tasks whose engine run the engine has not confirmed stopped. Shown as running in the tray."""
        with self._lock:
            return tuple(self._detached.values())

    def active_progress(self) -> tuple[str, ...]:
        """The latest engine step of each active run that has reported one."""
        with self._lock:
            return tuple(run.progress for run in self._active.values() if run.progress)

    @property
    def finished_count(self) -> int:
        """Tasks this relay has decided the end of (completed, failed, denied, stopped or handed over)."""
        with self._lock:
            return self._finished

    # -- controls (tray thread) ------------------------------------------------------------------

    def pause(self) -> None:
        with self._lock:
            self._paused = True

    def resume(self) -> None:
        """Clear pause and halt, then answer the approvals that were withheld."""
        with self._lock:
            self._paused = False
            self._halted = False
        self._flush_held()

    def stop(self) -> None:
        """STOP: stop every active run, mark each one stopped, and refuse new claims until resume."""
        with self._lock:
            self._halted = True
        self._end_active(STOPPED, "stopped from the companion")

    def kill(self) -> None:
        """Kill switch: end every active run now. The caller has already written the switch file, which
        refuses claims and approvals until it is released. Killed runs stay stopped after release."""
        self._end_active(STOPPED, KILL_REASON)
        self._attempt_detached()

    def enforce_kill_switch(self) -> bool:
        """Stop the active run while the kill-switch file is present. The controller calls this on a timer, so
        a switch written by another process stops the run even when its event stream is silent. True if it
        stopped a run."""
        if not self._gate.kill_engaged or not self.active_task_ids():
            return False
        self.kill()
        return True

    def take_over(self, task_id: str) -> bool:
        """Take Over: stop this task's engine run and mark it handed_over. False if it is not active."""
        with self._lock:
            run = self._active.pop(task_id, None)
            if run is None:
                return False
            run.final = HANDED_OVER
            self._held = [h for h in self._held if h.task_id != task_id]
        self._finalise_remote(run, HANDED_OVER, "taken over from the companion")
        return True

    def shutdown(self) -> None:
        self._shutdown.set()

    # -- main loop (relay thread) ----------------------------------------------------------------

    def run(self) -> None:
        """Loop until ``shutdown()``. Transient failures are retried with backoff; nothing escapes."""
        while not self._shutdown.is_set():
            try:
                self.step()
            except Exception:  # the thread boundary: an unexpected bug must not end the relay silently
                logger.exception("relay iteration failed; continuing")
                self._wait_before_retry()
            if not self.active_task_ids():
                self._sleep(self._poll)

    def step(self) -> None:
        """One relay iteration. Transport, queue and engine errors become a backoff wait."""
        self._retry_stops()
        try:
            self._flush_held()
            self.poll_once()
            self.pump()
            self._backoff.reset()
        except (httpx.TransportError, QueueError, EngineError) as exc:
            logger.warning("relay step failed (%s); retrying", type(exc).__name__)
            self._wait_before_retry()

    def poll_once(self) -> None:
        """Admit or deny queued tasks and start at most one run. Idle while halted or killed."""
        if self._gate.kill_engaged:
            return
        for task in self._queue.list_queued():
            verdict = self._gate.admit_task(task.capability)
            if verdict.allowed and len(task.prompt) > MAX_PROMPT_CHARS:
                verdict = Verdict(False, "prompt_too_long")
            if not verdict.allowed:
                self._report(task.id, DENIED, verdict.reason)
                continue
            # The slot is taken before the claim and the start, so a STOP that lands meanwhile sees it.
            run = ActiveRun(task=task, run_id=None)
            if not self._reserve(run):
                return
            started = False
            try:
                if not self._queue.claim(task.id):
                    continue
                started = True
                self._start(run)
                return
            finally:
                if not started:
                    self._unreserve(run)

    def pump(self) -> None:
        """Follow the active run to its end, reconnecting the event stream after drops."""
        run = self._current_run()
        lost = 0
        while run is not None and not self._shutdown.is_set() and not self._is_final(run) and not self.halted:
            try:
                for event in self._engine.stream_events(run.run_id, run.last_seq):
                    lost = 0
                    self._backoff.reset()
                    seq = event.get("seq")
                    if isinstance(seq, int):
                        run.last_seq = max(run.last_seq, seq)
                    if self._handle_event(run, event) or self._is_final(run):
                        return
                    if self._gate.kill_engaged:
                        # Switch written by another process (`kill-switch on`): stop the run after this event.
                        self.kill()
                        return
            except httpx.TransportError:
                logger.warning("event stream dropped; reconnecting")
            except EngineError:
                lost += 1
                if lost >= MAX_LOST_RUN_ATTEMPTS:
                    logger.warning("engine no longer knows the run; marking task failed")
                    self._finish(run, FAILED, "engine lost the run")
                    return
            self._wait_before_retry()

    # -- internals -------------------------------------------------------------------------------

    def _reserve(self, run: ActiveRun) -> bool:
        with self._lock:
            if self._halted or self._active:
                return False
            self._active[run.task.id] = run
            return True

    def _unreserve(self, run: ActiveRun) -> None:
        with self._lock:
            if self._active.get(run.task.id) is run:
                del self._active[run.task.id]

    def _start(self, run: ActiveRun) -> None:
        """Start the reserved run. A STOP, Take Over or kill that landed during start_run wins: the run is
        stopped on the engine and nothing is reported as running."""
        task = run.task
        try:
            run_id = self._engine.start_run(task.prompt, idempotency_key=f"companion-{task.id}")
        except EngineError as exc:
            self._unreserve(run)
            self._report(task.id, FAILED, str(exc))  # the engine client's messages carry no prompt or output
            return
        except httpx.TransportError:
            self._unreserve(run)
            self._report(task.id, FAILED, "engine unreachable")
            raise
        killed = self._gate.kill_engaged
        with self._lock:
            run.run_id = run_id
            decided = run.final is not None or self._halted or killed
        if decided:
            if not self._stop_engine_run(run_id):
                with self._lock:
                    self._detached[run_id] = task.id
            return
        self._report(task.id, RUNNING)
        self._send_progress(run, "status", RUN_STARTED_TEXT)

    def _current_run(self) -> ActiveRun | None:
        with self._lock:
            return next(iter(self._active.values()), None)

    def _is_final(self, run: ActiveRun) -> bool:
        with self._lock:
            return run.final is not None

    def _handle_event(self, run: ActiveRun, event: dict[str, Any]) -> bool:
        """Returns True when the run reached a terminal event."""
        name = event.get("event")
        if name == "approval.request":
            self._on_approval(run, event)
            return False
        if isinstance(name, str) and name in TERMINAL_EVENTS:
            self._finish(run, TERMINAL_EVENTS[name], _terminal_reason(name, event))
            return True
        if isinstance(name, str) and name in PROGRESS_EVENTS:
            kind, describe = PROGRESS_EVENTS[name]
            text = describe(event)
            self._note_progress(run, text)
            self._send_progress(run, kind, text)
        return False

    def _note_progress(self, run: ActiveRun, text: str) -> None:
        with self._lock:
            if run.final is None and text:  # a run a local STOP, kill or Take Over decided reports nothing more
                run.progress = _clip(text, limit=PROGRESS_LIMIT)

    def _send_progress(self, run: ActiveRun, kind: str, text: str) -> None:
        """Append one progress event to the queue. Best effort: a refused or lost event never fails the run,
        and the final status still follows. The text is already redacted and capped by ``_clip``."""
        with self._lock:
            if run.final is not None or not text:  # a run a local STOP, kill or Take Over decided reports nothing more
                return
            run.event_seq += 1
            seq = run.event_seq
        try:
            self._queue.progress(run.task.id, seq, kind, text)
        except StatusLocked:
            self._stop_after_remote_decision(run)
        except (httpx.TransportError, QueueError):
            logger.warning("progress event not recorded; the run continues")

    def _stop_after_remote_decision(self, run: ActiveRun) -> None:
        """The queue says the task is final: the web cancelled it, or it was handed over elsewhere. The remote
        status is already final, so nothing is reported here; the engine run is stopped and detached."""
        with self._lock:
            if run.final is None:
                run.final = STOPPED
            if self._active.get(run.task.id) is run:
                del self._active[run.task.id]
            self._held = [h for h in self._held if h.task_id != run.task.id]
        try:
            self._engine.stop_run(run.run_id)
        except (httpx.TransportError, EngineError):
            logger.warning("engine did not confirm the stop; the run is detached locally")

    def _on_approval(self, run: ActiveRun, event: dict[str, Any]) -> None:
        request = ApprovalRequest.from_event(event)
        capability = run.task.capability
        held = HeldApproval(run.task.id, run.run_id, request, capability)
        with self._lock:
            choice = self._gate.approval_choice(capability=capability, paused=self._paused, request=request)
            if choice is None:
                self._held.append(held)
                logger.info("approval withheld while paused")
                return
        if choice == "deny":
            logger.info("approval denied: the user has not approved this command")
        try:
            self._engine.respond_approval(run.run_id, request.request_id, choice)
        except httpx.TransportError:
            # The engine is still waiting on this approval and will not replay it, so keep it for step().
            with self._lock:
                self._held.append(held)
            logger.warning("approval answer failed; kept for the next attempt")

    def _flush_held(self) -> None:
        """Answer withheld approvals once unpaused. A failed answer stays held for the next attempt."""
        with self._lock:
            if self._paused or not self._held:
                return
            batch, self._held = self._held, []
            live = {r.run_id for r in self._active.values()}
        for held in batch:
            if held.run_id not in live:
                continue
            choice = self._gate.approval_choice(capability=held.capability, paused=False, request=held.request)
            try:
                self._engine.respond_approval(held.run_id, held.request.request_id, choice or "deny")
            except (httpx.TransportError, EngineError):
                with self._lock:
                    self._held.append(held)
                logger.warning("approval answer failed; kept for the next attempt")

    def _end_active(self, status: str, reason: str) -> None:
        """Mark every active run final, drop it and its held approvals, then report and stop each engine run."""
        with self._lock:
            victims = list(self._active.values())
            for run in victims:
                run.final = status
                del self._active[run.task.id]
            ended = {run.task.id for run in victims}
            self._held = [h for h in self._held if h.task_id not in ended]
        for run in victims:
            self._finalise_remote(run, status, reason)

    def _finish(self, run: ActiveRun, status: str, reason: str) -> None:
        with self._lock:
            if self._active.get(run.task.id) is run:
                del self._active[run.task.id]
            if run.final is not None:
                return  # a local STOP or Take Over already decided this task's status
        self._report(run.task.id, status, reason)

    def _finalise_remote(self, run: ActiveRun, status: str, reason: str) -> None:
        """Report the local decision first, so no late engine event can race it, then stop the engine run.
        A run still starting has no engine id yet; _start stops it once start_run returns."""
        try:
            self._report(run.task.id, status, reason)
        except (httpx.TransportError, QueueError):
            logger.warning("task status could not be recorded; the local decision still holds")
        if run.run_id is None:
            return
        if not self._stop_engine_run(run.run_id):
            with self._lock:
                self._detached[run.run_id] = run.task.id
            logger.warning("engine did not confirm the stop; the run stays listed until it does")

    def _stop_engine_run(self, run_id: str) -> bool:
        """One attempt to stop an engine run. False only when the engine could not be asked or answered."""
        try:
            self._engine.stop_run(run_id)  # False (409) means the run has already ended: that is a stop
        except (httpx.TransportError, EngineError):
            logger.warning("stop request to the engine failed")
            return False
        return True

    def _attempt_detached(self) -> bool:
        """One more attempt for every unconfirmed stop. True when none is left."""
        with self._lock:
            pending = list(self._detached)
        for run_id in pending:
            if self._stop_engine_run(run_id):
                with self._lock:
                    self._detached.pop(run_id, None)
        with self._lock:
            return not self._detached

    def _retry_stops(self) -> None:
        """Relay thread: retry unconfirmed stops, waiting with growing backoff between rounds."""
        with self._lock:
            if not self._detached:
                return
        if self._attempt_detached():
            self._stop_backoff.reset()
        else:
            self._sleep(self._stop_backoff.next_delay())

    def _report(self, task_id: str, status: str, reason: str = "") -> None:
        if status in ENDED_STATUSES:
            with self._lock:
                self._finished += 1
        try:
            self._queue.report(task_id, status, reason)
        except StatusLocked:
            logger.info("task status is sticky; update ignored")

    def _wait_before_retry(self) -> None:
        delay = self._backoff.next_delay()
        logger.info("retrying in %.1fs", delay)
        self._sleep(delay)
