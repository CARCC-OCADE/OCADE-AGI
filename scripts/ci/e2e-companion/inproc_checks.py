"""In-process control checks: the real companion code (controller, relay, queue, pairing, permissions)
against the stub cloud and the tiny engine. Deterministic, no model involved, runs on every OS.

Covered: STOP, approvals answered / held while paused / denied by the kill switch, a capability that is
not on the allowlist, and the kill switch refusing new tasks.
"""

import time
from collections.abc import Callable
from pathlib import Path

import httpx

from companion.config import CompanionConfig
from companion.controller import Companion, build_companion
from companion.pairing import PairingClient, enroll
from companion.token_store import ENGINE_KEY_ACCOUNT, TokenStore

from stub_server import PUBLISHABLE_KEY, StubState
from tiny_engine import TinyEngine

POLL = 0.2


class _Child:
    """Stands in for the engine process: the tiny engine is served by this process."""

    def __init__(self) -> None:
        self._code: int | None = None

    def poll(self) -> int | None:
        return self._code

    def terminate(self) -> None:
        self._code = 0

    kill = terminate

    def wait(self, timeout: float | None = None) -> int:
        return 0


def wait_for(predicate: Callable[[], bool], what: str, timeout: float = 20.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.05)
    raise AssertionError(f"timed out after {timeout}s waiting for {what}")


def stays(predicate: Callable[[], bool], what: str, seconds: float = 1.5) -> None:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if not predicate():
            raise AssertionError(f"{what} did not hold")
        time.sleep(0.05)


def pair(stub_url: str, state: StubState, directory: Path, code: str = "424242") -> None:
    state.issue_code(code)
    with httpx.Client(timeout=5.0, trust_env=False) as http:
        client = PairingClient(base_url=stub_url, publishable_key=state.key, http=http,
                               device_name="e2e-inproc", platform="linux")
        enroll(code, client=client, store=TokenStore(directory))


def make_companion(stub_url: str, engine: TinyEngine, directory: Path) -> Companion:
    TokenStore(directory).save(ENGINE_KEY_ACCOUNT, engine.state.api_key)
    config = CompanionConfig(
        supabase_url=stub_url, publishable_key=PUBLISHABLE_KEY, engine_base_url=engine.url,
        engine_argv=("tiny-engine",), task_backend="supabase", relay_poll_seconds=POLL)
    return build_companion(config, directory=directory, spawn=lambda argv: _Child(), health_interval=POLL)


class World:
    """One stub cloud, one tiny engine and a paired directory; each check gets a fresh Companion."""

    def __init__(self, stub_url: str, state: StubState, engine: TinyEngine, directory: Path) -> None:
        self.stub_url, self.state, self.engine, self.directory = stub_url, state, engine, directory
        pair(stub_url, state, directory)

    def run(self, check: Callable[["World", Companion], None]) -> None:
        companion = make_companion(self.stub_url, self.engine, self.directory)
        companion.start()
        try:
            check(self, companion)
        finally:
            companion.release_kill_switch()
            companion.quit()

    def status(self, tid: str) -> str | None:
        return self.state.status(tid)

    def reason(self, tid: str) -> str:
        return next(t["reason"] for t in self.state.snapshot() if t["id"] == tid)

    def engine_run(self, prompt_part: str) -> dict:
        runs = [r for r in self.engine.state.summary() if prompt_part in r["prompt"]]
        assert runs, f"engine never saw a run for {prompt_part}"
        return runs[-1]


def check_approval_answered(w: World, c: Companion) -> None:
    tid = w.state.add_task("chat.run", "NEEDS_APPROVAL answered")
    wait_for(lambda: w.status(tid) == "completed", "task completed")
    assert w.engine_run("NEEDS_APPROVAL answered")["choices"] == ["once"]


def check_approval_held_while_paused(w: World, c: Companion) -> None:
    c.pause()
    tid = w.state.add_task("chat.run", "NEEDS_APPROVAL held")
    wait_for(lambda: c.snapshot().held_approvals == 1, "approval held")
    stays(lambda: w.engine_run("NEEDS_APPROVAL held")["choices"] == [] and w.status(tid) == "running",
          "approval withheld while paused")
    c.resume()
    wait_for(lambda: w.status(tid) == "completed", "task completed after resume")
    assert w.engine_run("NEEDS_APPROVAL held")["choices"] == ["once"]


def check_approval_denied_by_kill_switch(w: World, c: Companion) -> None:
    c.pause()
    tid = w.state.add_task("chat.run", "NEEDS_APPROVAL killed")
    wait_for(lambda: c.snapshot().held_approvals == 1, "approval held")
    c.engage_kill_switch()
    c.resume()
    wait_for(lambda: w.status(tid) == "failed", "task failed after the approval was denied")
    assert w.engine_run("NEEDS_APPROVAL killed")["choices"] == ["deny"]


def check_capability_denied(w: World, c: Companion) -> None:
    tid = w.state.add_task("shell.exec", "should never reach the engine")
    wait_for(lambda: w.status(tid) == "denied", "task denied")
    assert w.reason(tid) == "capability_not_allowed"
    assert not [r for r in w.engine.state.summary() if "never reach" in r["prompt"]]


def check_kill_switch_refuses_new_tasks(w: World, c: Companion) -> None:
    c.engage_kill_switch()
    # A poll that started before the switch went on may still list a task queued right now and then deny it
    # (reason kill_switch_engaged). Let that poll finish so the task below meets the idle relay.
    time.sleep(POLL * 3)
    tid = w.state.add_task("chat.run", "after the kill switch")
    stays(lambda: w.status(tid) == "queued", "task stays queued while the kill switch is on", seconds=2.0)
    assert not [r for r in w.engine.state.summary() if "after the kill switch" in r["prompt"]]
    c.release_kill_switch()
    wait_for(lambda: w.status(tid) == "completed", "task runs once the kill switch is off")


def check_stop(w: World, c: Companion) -> None:
    tid = w.state.add_task("chat.run", "SLOW stop me")
    wait_for(lambda: w.status(tid) == "running", "task running")
    c.stop()
    wait_for(lambda: w.status(tid) == "stopped", "task stopped")
    assert w.engine_run("SLOW stop me")["stopped"] is True
    later = w.state.add_task("chat.run", "after stop")
    stays(lambda: w.status(later) == "queued", "no new claims after STOP", seconds=1.5)
    c.resume()
    wait_for(lambda: w.status(later) == "completed", "claims resume after resume()")
    assert w.status(tid) == "stopped", "a stopped task never changes status"


CHECKS: dict[str, Callable[[World, Companion], None]] = {
    "approval answered once": check_approval_answered,
    "approval held while paused, answered on resume": check_approval_held_while_paused,
    "approval denied when the kill switch is on": check_approval_denied_by_kill_switch,
    "capability off the allowlist is denied": check_capability_denied,
    "kill switch refuses new tasks": check_kill_switch_refuses_new_tasks,
    "STOP stops the run and blocks new claims": check_stop,
}


def run_all(directory: Path) -> list[tuple[str, bool, str]]:
    """Run every check against fresh servers. Returns (name, passed, detail)."""
    from stub_server import StubServer

    stub = StubServer(0, StubState()).start()
    engine = TinyEngine(0, "e2e-inproc-engine-key-0123456789").start()
    results: list[tuple[str, bool, str]] = []
    try:
        world = World(stub.url, stub.state, engine, directory)
        for name, check in CHECKS.items():
            try:
                world.run(check)
                results.append((name, True, ""))
            except AssertionError as exc:
                results.append((name, False, str(exc)))
    finally:
        stub.stop()
        engine.stop()
    return results
