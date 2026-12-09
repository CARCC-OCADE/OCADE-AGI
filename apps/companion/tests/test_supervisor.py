"""Engine supervisor: health checks, crash restarts, backoff, and clean stop. No real processes."""

import subprocess

import httpx

from companion.backoff import Backoff, BackoffPolicy
from companion.supervisor import EngineSupervisor, SupervisorState


class FakeProc:
    def __init__(self) -> None:
        self.exit_code: int | None = None
        self.terminated = False
        self.killed = False
        self.wait_timeouts_left = 0

    def poll(self):
        return self.exit_code

    def terminate(self) -> None:
        self.terminated = True
        self.exit_code = 0

    def kill(self) -> None:
        self.killed = True
        self.exit_code = -9

    def wait(self, timeout=None):
        if self.wait_timeouts_left:
            self.wait_timeouts_left -= 1
            raise subprocess.TimeoutExpired(cmd="engine", timeout=timeout or 0)
        return self.exit_code or 0


class Spawner:
    def __init__(self, fail_first: int = 0) -> None:
        self.children: list[FakeProc] = []
        self.fail_first = fail_first

    def __call__(self, argv):
        if self.fail_first:
            self.fail_first -= 1
            raise OSError("no such executable")
        proc = FakeProc()
        self.children.append(proc)
        return proc


def _supervisor(spawn, *, healthy=lambda: True, policy=None, sleeps=None):
    sleeps = sleeps if sleeps is not None else []
    supervisor = EngineSupervisor(
        argv=("ocade", "gateway", "run"),
        health=healthy,
        spawn=spawn,
        backoff=Backoff(policy or BackoffPolicy(base=1.0, factor=2.0, cap=4.0)),
        sleep=sleeps.append,
    )
    return supervisor, sleeps


def test_an_unhealthy_engine_is_restarted_after_three_failed_checks():
    spawn = Spawner()
    supervisor, sleeps = _supervisor(spawn, healthy=lambda: False)
    supervisor.start()

    for _ in range(2):
        supervisor.tick()
    assert supervisor.restarts == 0, "two failed checks are not enough"

    supervisor.tick()

    assert supervisor.restarts == 1
    assert sleeps == [1.0]
    assert spawn.children[0].terminated, "the unhealthy child is stopped before its replacement"
    assert len(spawn.children) == 2


def test_a_gateway_that_already_serves_this_home_is_not_respawned():
    class ExitsWithAlreadyRunning(FakeProc):
        def poll(self):
            return 78

    spawned: list[FakeProc] = []

    def spawn(argv):
        proc = ExitsWithAlreadyRunning()
        spawned.append(proc)
        return proc

    supervisor, sleeps = _supervisor(spawn)
    supervisor.start()
    for _ in range(3):
        supervisor.tick()

    assert supervisor.state is SupervisorState.REFUSED
    assert len(spawned) == 1, "exit 78 must not be respawned"
    assert sleeps == [], "and must not wait out a backoff loop either"
    assert supervisor.restarts == 0


def test_a_health_probe_that_cannot_connect_counts_as_unhealthy():
    def refused():
        raise httpx.ConnectError("engine not listening yet")

    supervisor, _ = _supervisor(Spawner(), healthy=refused)
    supervisor.start()
    assert supervisor.tick() is SupervisorState.UNHEALTHY


def test_a_crashed_child_is_restarted_with_growing_backoff_capped_at_the_policy_maximum():
    spawn = Spawner()
    supervisor, sleeps = _supervisor(spawn)
    supervisor.start()
    for _ in range(4):
        spawn.children[-1].exit_code = 1  # the engine dies
        supervisor.tick()

    assert sleeps == [1.0, 2.0, 4.0, 4.0]
    assert supervisor.restarts == 4


def test_a_healthy_check_resets_the_backoff():
    spawn = Spawner()
    health = {"ok": False}
    supervisor, sleeps = _supervisor(spawn, healthy=lambda: health["ok"])
    supervisor.start()
    spawn.children[-1].exit_code = 1
    supervisor.tick()  # restart after 1.0s
    health["ok"] = True
    supervisor.tick()  # healthy: backoff resets
    assert supervisor.state is SupervisorState.HEALTHY
    spawn.children[-1].exit_code = 1
    supervisor.tick()

    assert sleeps == [1.0, 1.0]


def test_an_executable_that_cannot_start_is_retried_after_a_delay():
    spawn = Spawner(fail_first=1)
    supervisor, sleeps = _supervisor(spawn)
    supervisor.start()

    assert supervisor.state is SupervisorState.STOPPED
    supervisor.tick()

    assert sleeps == [1.0]
    assert supervisor.state is SupervisorState.STARTING
    assert len(spawn.children) == 1


def test_stop_kills_a_child_that_ignores_terminate():
    spawn = Spawner()
    supervisor, _ = _supervisor(spawn)
    supervisor.start()
    child = spawn.children[0]
    child.wait_timeouts_left = 1

    supervisor.stop()

    assert child.terminated and child.killed
    assert supervisor.state is SupervisorState.STOPPED


def test_backoff_policy_refuses_nonsense():
    import pytest

    with pytest.raises(ValueError):
        BackoffPolicy(base=0.0)
    with pytest.raises(ValueError):
        BackoffPolicy(base=5.0, cap=1.0)
