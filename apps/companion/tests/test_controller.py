"""Controller wiring: build_companion, the engine key, tray actions, and the background threads."""

import time
from collections.abc import Callable

import httpx
import pytest

from companion.config import CompanionConfig
from companion.controller import Companion, build_companion, status_text
from companion.errors import CompanionError
from companion.permissions import KillSwitch
from companion.queue import COMPLETED, STOPPED, LocalFileTaskQueue
from companion.supervisor import SupervisorState
from companion.token_store import ENGINE_KEY_ACCOUNT, TokenStore
from support import ENGINE_KEY, FakeEngine, MemoryKeyring, make_harness, terminal_event


class FakeProc:
    def signal_tree(self, *, force):
        pass

    def poll(self):
        return None

    def terminate(self):
        pass

    def kill(self):
        pass

    def wait(self, timeout=None):
        return 0


def _build(state_dir, engine: FakeEngine, *, opener: Callable[[str], object] | None = None, **config):
    backend = MemoryKeyring()
    TokenStore(state_dir, backend).save(ENGINE_KEY_ACCOUNT, ENGINE_KEY)  # the engine and companion share this key
    return build_companion(
        CompanionConfig(**config),
        directory=state_dir,
        transport=httpx.MockTransport(engine.handler),
        keyring_backend=backend,
        spawn=lambda argv: FakeProc(),
        opener=opener or (lambda url: True),
        health_interval=0.01,
    )


def test_a_supervision_step_that_raises_does_not_end_supervision(state_dir):
    class FlakySupervisor:
        state = SupervisorState.HEALTHY

        def __init__(self) -> None:
            self.ticks = 0

        def start(self) -> None:
            pass

        def stop(self) -> None:
            pass

        def tick(self) -> SupervisorState:
            self.ticks += 1
            if self.ticks == 1:
                raise RuntimeError("a bug in one health check")
            return SupervisorState.HEALTHY

    supervisor = FlakySupervisor()
    harness = make_harness(state_dir)
    companion = Companion(config=CompanionConfig(), supervisor=supervisor, relay=harness.relay,
                          kill_switch=KillSwitch(state_dir), directory=state_dir, health_interval=0.001)
    companion.start()
    deadline = time.monotonic() + 5
    while supervisor.ticks < 3 and time.monotonic() < deadline:
        time.sleep(0.01)
    companion.quit()

    assert supervisor.ticks >= 3, "the loop must keep ticking after one step raised"


def test_build_creates_an_engine_key_once_and_keeps_it(state_dir):
    backend = MemoryKeyring()
    build_companion(CompanionConfig(), directory=state_dir, keyring_backend=backend,
                    transport=httpx.MockTransport(FakeEngine().handler), spawn=lambda a: FakeProc())
    key = TokenStore(state_dir, backend).load(ENGINE_KEY_ACCOUNT)
    assert key is not None and len(key) >= 32

    build_companion(CompanionConfig(), directory=state_dir, keyring_backend=backend,
                    transport=httpx.MockTransport(FakeEngine().handler), spawn=lambda a: FakeProc())
    assert TokenStore(state_dir, backend).load(ENGINE_KEY_ACCOUNT) == key


def test_tray_actions_map_onto_the_relay_state(state_dir):
    opened: list[str] = []
    companion = _build(state_dir, FakeEngine(), website_url="https://ocade.test/app",
                       opener=lambda url: opened.append(url) or True)

    companion.pause()
    assert companion.snapshot().paused
    companion.resume()
    assert not companion.snapshot().paused

    assert companion.take_over_active() is False, "nothing is running yet"
    assert companion.open_website() is True
    assert opened == ["https://ocade.test/app"]

    companion.engage_kill_switch()
    assert companion.snapshot().kill_switch
    assert "kill switch on" in status_text(companion.snapshot())
    companion.release_kill_switch()
    assert not companion.snapshot().kill_switch


def test_kill_switch_engaged_from_the_controller_stops_the_running_task(state_dir):
    engine = FakeEngine()
    companion = _build(state_dir, engine)
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")
    companion._relay.poll_once()
    engine.script("run-1", [lambda: companion.engage_kill_switch(), terminal_event("run.completed", seq=2)])

    companion._relay.pump()

    assert companion.snapshot().kill_switch
    assert engine.stopped == ["run-1"]
    assert queue.status_of("t1") == STOPPED
    assert companion.snapshot().active_tasks == ()


def test_resume_clears_a_stop_as_well_as_a_pause(state_dir):
    companion = _build(state_dir, FakeEngine())
    companion.stop()
    assert companion.snapshot().halted
    companion.resume()
    assert not companion.snapshot().halted, "after STOP, Resume must be the way back"


def test_open_website_is_disabled_without_a_configured_url(state_dir):
    companion = _build(state_dir, FakeEngine())
    assert companion.website_configured is False
    assert companion.open_website() is False


def test_the_supabase_backend_refuses_to_start_unpaired(state_dir):
    with pytest.raises(CompanionError, match="not paired"):
        _build(state_dir, FakeEngine(), task_backend="supabase",
               supabase_url="https://project.test", publishable_key="pk-test")


def test_background_threads_run_a_task_and_stop_on_quit(state_dir):
    engine = FakeEngine()
    engine.script("run-1", [terminal_event("run.completed", seq=1)])
    companion = _build(state_dir, engine, relay_poll_seconds=0.01)
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    queue.add_task("t1", "chat.run", "hi")

    companion.start()
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and queue.status_of("t1") != COMPLETED:
        time.sleep(0.01)
    companion.quit()

    assert queue.status_of("t1") == COMPLETED
    assert all(not thread.is_alive() for thread in companion._threads), "quit must stop both threads"
    assert companion.closed
