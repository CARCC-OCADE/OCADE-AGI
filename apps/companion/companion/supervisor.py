"""Engine supervisor: starts the engine, health-checks it, restarts it with backoff.

The child is tracked by the ``Popen`` handle this module creates. It is never found by scanning
the process table or by matching argv (HX003). Restarts wait for ``Backoff``; a healthy answer
resets it.
"""

import logging
import os
import shutil
import signal
import subprocess
import time
from collections.abc import Callable, Mapping, Sequence
from enum import Enum
from typing import Protocol

import httpx

from companion.backoff import Backoff

logger = logging.getLogger("ocade.companion.supervisor")

HEALTH_FAILURES_BEFORE_RESTART = 3


class ProcessHandle(Protocol):
    def poll(self) -> int | None: ...
    def wait(self, timeout: float | None = None) -> int: ...
    def signal_tree(self, *, force: bool) -> None: ...  # the child and everything it started


Spawner = Callable[[Sequence[str]], ProcessHandle]


class SupervisorState(Enum):
    STOPPED = "stopped"
    STARTING = "starting"
    HEALTHY = "healthy"
    UNHEALTHY = "unhealthy"
    REFUSED = "refused"  # another gateway already serves this OCADE home; respawning would only loop


# ``ocade gateway run`` exits 78 (EX_CONFIG) when a gateway already holds this home. That is not a crash.
EXIT_GATEWAY_ALREADY_RUNNING = 78


def taskkill_argv(pid: int, *, force: bool) -> list[str]:
    """The Windows command that stops a process and every process it started."""
    return ["taskkill", "/T", *(["/F"] if force else []), "/PID", str(pid)]


class EngineProcess:
    """A started engine. Its process group (POSIX, the child leads it: see ``make_spawner``) or its process
    tree (Windows) is what ``signal_tree`` reaches, so engine children do not outlive a stop."""

    def __init__(self, popen: subprocess.Popen) -> None:
        self._popen = popen

    def poll(self) -> int | None:
        return self._popen.poll()

    def wait(self, timeout: float | None = None) -> int:
        return self._popen.wait(timeout=timeout)

    def signal_tree(self, *, force: bool) -> None:
        if os.name == "nt":
            subprocess.run(taskkill_argv(self._popen.pid, force=force), check=False, capture_output=True, timeout=30)
            return
        try:
            os.killpg(self._popen.pid, signal.SIGKILL if force else signal.SIGTERM)
        except ProcessLookupError:
            pass  # nothing is left in the group


# What the engine needs from the companion's environment. Anything else, such as tokens or provider keys in
# the user's shell, stays out: the engine reads its own settings and keys from its OCADE home.
_ENGINE_ENV_NAMES = (
    "PATH", "HOME", "USERPROFILE", "OCADE_HOME", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "TMPDIR", "TEMP", "TMP",
    "SYSTEMROOT", "COMSPEC", "PATHEXT", "APPDATA", "LOCALAPPDATA",
)


def engine_child_env(environ: Mapping[str, str], extra: Mapping[str, str]) -> dict[str, str]:
    """The engine's environment: the allow-listed variables of ``environ`` plus ``extra``."""
    inherited = {name: environ[name] for name in _ENGINE_ENV_NAMES if name in environ}
    return {**inherited, **extra}


def resolve_engine_argv(argv: Sequence[str], which: Callable[[str], str | None] = shutil.which) -> tuple[str, ...]:
    """The engine command with its program as an absolute path, found on PATH at start. A program that is not
    found is returned as given, so the supervisor reports it when it tries to start the engine."""
    found = which(argv[0])
    return (os.path.abspath(found), *argv[1:]) if found else tuple(argv)


def make_spawner(child_env: Mapping[str, str]) -> Spawner:
    """A spawner that starts the engine as a detached child with no stdin and no console window.

    ``child_env`` (the engine key the engine must accept) is added to the allow-listed environment only.
    The engine's output is discarded here; its own logs live under the OCADE home.
    """
    env = engine_child_env(os.environ, child_env)
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

    def spawn(argv: Sequence[str]) -> ProcessHandle:
        return EngineProcess(subprocess.Popen(
            list(argv),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            creationflags=creationflags,
        ))

    return spawn


class EngineSupervisor:
    def __init__(
        self,
        *,
        argv: Sequence[str],
        health: Callable[[], bool],
        spawn: Spawner,
        backoff: Backoff | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._argv = tuple(argv)
        self._health = health
        self._spawn = spawn
        self._backoff = backoff or Backoff()
        self._sleep = sleep
        self._proc: ProcessHandle | None = None
        self._failures = 0
        self.state = SupervisorState.STOPPED
        self.restarts = 0

    def tick(self) -> SupervisorState:
        """One supervision step: restart a dead child, or count a failed health check."""
        if self.state is SupervisorState.REFUSED:
            return self.state
        exit_code = self._proc.poll() if self._proc is not None else None
        if exit_code == EXIT_GATEWAY_ALREADY_RUNNING:
            logger.warning("engine refused to start: another gateway serves this OCADE home")
            self._proc = None
            self.state = SupervisorState.REFUSED
            return self.state
        if self._proc is None or exit_code is not None:
            self._restart("exited" if self._proc is not None else "not started")
            return self.state
        if self._is_healthy():
            self._failures = 0
            self._backoff.reset()
            self.state = SupervisorState.HEALTHY
            return self.state
        self._failures += 1
        self.state = SupervisorState.UNHEALTHY
        if self._failures >= HEALTH_FAILURES_BEFORE_RESTART:
            self._restart("unhealthy")
        return self.state

    def stop(self) -> None:
        """Stop the engine and everything it started: ask the tree to stop, wait for the engine, then force
        the tree down. The force pass runs even after a clean exit, because children can outlive their parent."""
        proc, self._proc = self._proc, None
        self.state = SupervisorState.STOPPED
        if proc is None:
            return
        proc.signal_tree(force=False)
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
        proc.signal_tree(force=True)
        proc.wait(timeout=5)

    def start(self) -> None:
        """First launch: no backoff, the engine is simply not running yet."""
        self._spawn_child()

    def _is_healthy(self) -> bool:
        try:
            return bool(self._health())
        except httpx.TransportError:
            return False  # refused or dropped: the engine is not answering yet

    def _restart(self, reason: str) -> None:
        self.stop()
        delay = self._backoff.next_delay()
        logger.info("engine %s; restarting in %.1fs", reason, delay)
        self._sleep(delay)
        self.restarts += 1
        self._spawn_child()

    def _spawn_child(self) -> None:
        self.state = SupervisorState.STARTING
        self._failures = 0
        try:
            self._proc = self._spawn(self._argv)
        except OSError:
            # Leaves _proc empty, so the next tick retries after a longer delay.
            logger.warning("engine executable could not be started")
            self._proc = None
            self.state = SupervisorState.STOPPED
