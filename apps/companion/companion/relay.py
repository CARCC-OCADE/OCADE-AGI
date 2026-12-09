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
from companion.permissions import PermissionGate
from companion.queue import COMPLETED, DENIED, FAILED, HANDED_OVER, RUNNING, STOPPED, Task, TaskQueue

logger = logging.getLogger("ocade.companion.relay")

TERMINAL_EVENTS: dict[str, str] = {
    "run.completed": COMPLETED,
    "run.failed": FAILED,
    "run.cancelled": FAILED,
    "run.interrupted": FAILED,
}
MAX_LOST_RUN_ATTEMPTS = 5


@dataclass
class ActiveRun:
    task: Task
    run_id: str
    last_seq: int = -1
    final: str | None = field(default=None)  # set once, by a local STOP or Take Over


@dataclass(frozen=True)
class HeldApproval:
    task_id: str
    run_id: str
    request_id: str | None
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
        self._held: list[HeldApproval] = []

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
            victims = list(self._active.values())
            for run in victims:
                run.final = STOPPED
                del self._active[run.task.id]
            ended = {run.task.id for run in victims}
            self._held = [h for h in self._held if h.task_id not in ended]
        for run in victims:
            self._finalise_remote(run, STOPPED, "stopped from the companion")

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
        with self._lock:
            if self._halted or self._active or self._gate.kill_engaged:
                return
        for task in self._queue.list_queued():
            verdict = self._gate.admit_task(task.capability)
            if not verdict.allowed:
                self._report(task.id, DENIED, verdict.reason)
                continue
            if not self._queue.claim(task.id):
                continue
            self._start(task)
            return

    def pump(self) -> None:
        """Follow the active run to its end, reconnecting the event stream after drops."""
        run = self._current_run()
        lost = 0
        while run is not None and not self._shutdown.is_set() and not self._is_final(run):
            try:
                for event in self._engine.stream_events(run.run_id, run.last_seq):
                    lost = 0
                    self._backoff.reset()
                    seq = event.get("seq")
                    if isinstance(seq, int):
                        run.last_seq = max(run.last_seq, seq)
                    if self._handle_event(run, event) or self._is_final(run):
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

    def _start(self, task: Task) -> None:
        try:
            run_id = self._engine.start_run(task.prompt, idempotency_key=f"companion-{task.id}")
        except EngineError:
            self._report(task.id, FAILED, "engine refused the run")
            return
        except httpx.TransportError:
            self._report(task.id, FAILED, "engine unreachable")
            raise
        run = ActiveRun(task=task, run_id=run_id)
        with self._lock:
            # STOP can land while start_run is in flight. It saw no active run, so this one is still ours to stop.
            halted = self._halted
            if halted:
                run.final = STOPPED
            else:
                self._active[task.id] = run
        if halted:
            self._finalise_remote(run, STOPPED, "stopped from the companion")
            return
        try:
            self._report(task.id, RUNNING)
        except (httpx.TransportError, QueueError):
            # Tracked before the report, so a failed report can never leave an engine run nobody controls.
            logger.warning("could not record the start; stopping the run")
            self._abandon(run)

    def _abandon(self, run: ActiveRun) -> None:
        """Stop a run the server never recorded as started, and record it as failed."""
        with self._lock:
            if self._active.get(run.task.id) is not run:
                return  # a local STOP or Take Over already owns this run and reports its status
            del self._active[run.task.id]
            run.final = FAILED
        try:
            self._engine.stop_run(run.run_id)
        except (httpx.TransportError, EngineError):
            logger.warning("engine did not confirm the stop of an unrecorded run")
        try:
            self._report(run.task.id, FAILED, "could not record the start")
        except (httpx.TransportError, QueueError):
            logger.warning("task status could not be recorded; the run is stopped locally")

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
            self._finish(run, TERMINAL_EVENTS[name], name)
            return True
        return False

    def _on_approval(self, run: ActiveRun, event: dict[str, Any]) -> None:
        request_id = event.get("request_id") if isinstance(event.get("request_id"), str) else None
        capability = run.task.capability
        held = HeldApproval(run.task.id, run.run_id, request_id, capability)
        with self._lock:
            choice = self._gate.approval_choice(capability=capability, paused=self._paused)
            if choice is None:
                self._held.append(held)
                logger.info("approval withheld while paused")
                return
        try:
            self._engine.respond_approval(run.run_id, request_id, choice)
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
            choice = self._gate.approval_choice(capability=held.capability, paused=False)
            try:
                self._engine.respond_approval(held.run_id, held.request_id, choice or "deny")
            except (httpx.TransportError, EngineError):
                with self._lock:
                    self._held.append(held)
                logger.warning("approval answer failed; kept for the next attempt")

    def _finish(self, run: ActiveRun, status: str, reason: str) -> None:
        with self._lock:
            if self._active.get(run.task.id) is run:
                del self._active[run.task.id]
            if run.final is not None:
                return  # a local STOP or Take Over already decided this task's status
        self._report(run.task.id, status, reason)

    def _finalise_remote(self, run: ActiveRun, status: str, reason: str) -> None:
        """Report the local decision first, so no late engine event can race it, then stop the engine run."""
        try:
            self._report(run.task.id, status, reason)
        except (httpx.TransportError, QueueError):
            logger.warning("task status could not be recorded; the local decision still holds")
        try:
            self._engine.stop_run(run.run_id)
        except (httpx.TransportError, EngineError):
            logger.warning("engine did not confirm the stop; the run is detached locally")

    def _report(self, task_id: str, status: str, reason: str = "") -> None:
        try:
            self._queue.report(task_id, status, reason)
        except StatusLocked:
            logger.info("task status is sticky; update ignored")

    def _wait_before_retry(self) -> None:
        delay = self._backoff.next_delay()
        logger.info("retrying in %.1fs", delay)
        self._sleep(delay)
