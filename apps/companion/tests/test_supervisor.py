"""Engine supervisor: health checks, crash restarts, backoff, and clean stop.

Most tests use fake children. The process-tree tests start real processes, POSIX only.
"""

import os
import subprocess
import time
from pathlib import Path

import httpx
import pytest

from companion.backoff import Backoff, BackoffPolicy
from companion.supervisor import (
    EngineSupervisor, SupervisorState, make_spawner, resolve_engine_argv, taskkill_argv,
)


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

    def signal_tree(self, *, force: bool) -> None:
        self.kill() if force else self.terminate()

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


def _alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    status = Path(f"/proc/{pid}/status")  # a zombie has exited; only its parent has not reaped it yet
    return not (status.exists() and "State:\tZ" in status.read_text(encoding="utf-8"))


def test_taskkill_stops_the_whole_windows_tree():
    assert taskkill_argv(4321, force=False) == ["taskkill", "/T", "/PID", "4321"]
    assert taskkill_argv(4321, force=True) == ["taskkill", "/T", "/F", "/PID", "4321"]


@pytest.mark.skipif(os.name == "nt", reason="POSIX process group")
def test_stop_takes_down_the_processes_the_engine_started(tmp_path):
    pidfile = tmp_path / "grandchild.pid"
    script = f'sleep 300 & echo $! > "{pidfile}"; wait'  # the engine starts a child that outlives its parent
    supervisor = EngineSupervisor(argv=("sh", "-c", script), health=lambda: True,
                                  spawn=make_spawner({}), sleep=lambda _s: None)
    supervisor.start()
    deadline = time.monotonic() + 5
    while not (pidfile.exists() and pidfile.read_text().strip()):
        assert time.monotonic() < deadline, "the engine never started its child"
        time.sleep(0.02)
    grandchild = int(pidfile.read_text())
    assert _alive(grandchild)

    supervisor.stop()

    deadline = time.monotonic() + 5
    while _alive(grandchild) and time.monotonic() < deadline:
        time.sleep(0.02)
    assert not _alive(grandchild), "stop must take the engine's whole process group down"


@pytest.mark.skipif(os.name == "nt", reason="uses sh and env")
def test_the_engine_child_gets_only_the_environment_it_needs(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-not-for-the-engine-0001")
    monkeypatch.setenv("GITHUB_TOKEN", "ghp-test-not-for-the-engine-0001")
    monkeypatch.setenv("OCADE_HOME", str(tmp_path / "home"))
    dump = tmp_path / "child-env.txt"
    spawn = make_spawner({"API_SERVER_KEY": "engine-key-for-this-test-only"})

    child = spawn(("sh", "-c", f'env > "{dump}"'))
    assert child.wait(timeout=10) == 0
    seen = dump.read_text()

    assert "API_SERVER_KEY=engine-key-for-this-test-only" in seen
    assert f"OCADE_HOME={tmp_path / 'home'}" in seen
    assert "PATH=" in seen
    assert "OPENAI_API_KEY" not in seen and "GITHUB_TOKEN" not in seen


def test_the_engine_command_is_resolved_to_an_absolute_path_when_it_is_on_path():
    found = {"ocade": "/opt/ocade/bin/ocade"}
    assert resolve_engine_argv(("ocade", "gateway", "run"), which=found.get) == (
        "/opt/ocade/bin/ocade", "gateway", "run")
    assert resolve_engine_argv(("missing", "run"), which=found.get) == ("missing", "run"), \
        "an engine that is not found is left as given, so the supervisor reports it on start"
