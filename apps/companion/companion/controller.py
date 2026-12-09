"""The controller: the one object the tray and the CLI call.

It owns the engine supervisor, the task relay and the permission gate, and runs two background
threads: one for engine health and restarts, one for the relay. Tray actions map one-to-one onto the
methods below, so the menu holds no logic of its own.
"""

import logging
import secrets
import threading
import webbrowser
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import httpx
from keyring.backend import KeyringBackend

from companion.config import CompanionConfig
from companion.engine import EngineClient
from companion.errors import CompanionError
from companion.pairing import load_device
from companion.permissions import ApprovalPolicy, CapabilityPolicy, KillSwitch, PermissionGate
from companion.queue import LocalFileTaskQueue, SupabaseTaskQueue, TaskQueue
from companion.relay import TaskRelay
from companion.supervisor import EngineSupervisor, Spawner, make_spawner, resolve_engine_argv
from companion.token_store import ENGINE_KEY_ACCOUNT, TokenStore
from companion.tray_mode import TrayMode, load_tray_mode, save_tray_mode

logger = logging.getLogger("ocade.companion.controller")

LOCAL_TASKS_FILE = "tasks.json"
HEALTH_INTERVAL_SECONDS = 5.0
KILL_SWITCH_POLL_SECONDS = 1.0


@dataclass(frozen=True)
class CompanionStatus:
    engine: str
    paused: bool
    halted: bool
    kill_switch: bool
    active_tasks: tuple[str, ...]
    held_approvals: int
    finished_tasks: int = 0
    progress: tuple[str, ...] = ()
    unconfirmed_stops: int = 0


def status_text(status: CompanionStatus) -> str:
    """The one-line status shown in the tray and the floating bar."""
    if status.kill_switch:
        mode = "kill switch on"
    elif status.halted:
        mode = "stopped"
    elif status.paused:
        mode = "paused"
    else:
        mode = "running"
    tasks = f"{len(status.active_tasks)} task(s)"
    held = f", {status.held_approvals} approval(s) held" if status.held_approvals else ""
    unconfirmed = f", {status.unconfirmed_stops} stop(s) not confirmed" if status.unconfirmed_stops else ""
    step = f", now: {status.progress[0]}" if status.progress else ""
    return f"OCADE: {mode}, engine {status.engine}, {tasks}{held}{unconfirmed}{step}"


class Companion:
    def __init__(
        self,
        *,
        config: CompanionConfig,
        supervisor: EngineSupervisor,
        relay: TaskRelay,
        kill_switch: KillSwitch,
        directory: Path,
        tray_mode: TrayMode = TrayMode.AUTO_HIDE,
        opener: Callable[[str], object] = webbrowser.open,
        health_interval: float = HEALTH_INTERVAL_SECONDS,
    ) -> None:
        self._config = config
        self._supervisor = supervisor
        self._relay = relay
        self._kill = kill_switch
        self._directory = directory
        self._tray_mode = tray_mode
        self._opener = opener
        self._health_interval = health_interval
        self._engine_lock = threading.Lock()
        self._quit = threading.Event()
        self._threads: list[threading.Thread] = []

    # -- lifecycle -------------------------------------------------------------------------------

    def start(self) -> None:
        with self._engine_lock:
            self._supervisor.start()
        self._threads = [
            _daemon_thread(self._supervise, "ocade-companion-engine"),
            _daemon_thread(self._relay.run, "ocade-companion-relay"),
            _daemon_thread(self._watch_kill_switch, "ocade-companion-kill-switch"),
        ]
        for thread in self._threads:
            thread.start()

    def wait(self) -> None:
        """Block until quit (headless mode)."""
        self._quit.wait()

    @property
    def closed(self) -> bool:
        return self._quit.is_set()

    @property
    def website_configured(self) -> bool:
        return bool(self._config.website_url)

    @property
    def tray_mode(self) -> TrayMode:
        return self._tray_mode

    def set_tray_mode(self, mode: TrayMode) -> None:
        """Persist the mode first; the tray picks it up on its next refresh, with no restart."""
        save_tray_mode(self._directory, mode)
        self._tray_mode = mode

    def toggle_tray_mode(self) -> None:
        self.set_tray_mode(TrayMode.AUTO_HIDE if self._tray_mode is TrayMode.ALWAYS_ON else TrayMode.ALWAYS_ON)

    def quit(self) -> None:
        self._quit.set()
        self._relay.shutdown()
        with self._engine_lock:
            self._supervisor.stop()
        for thread in self._threads:
            thread.join(timeout=5)

    def _watch_kill_switch(self) -> None:
        """Polls the switch file on its own timer: the relay's event stream may be silent for a long time."""
        while not self._quit.wait(KILL_SWITCH_POLL_SECONDS):
            try:
                self._relay.enforce_kill_switch()
            except Exception:  # the safety check must outlive an unexpected error
                logger.exception("kill-switch check failed; continuing")

    def _supervise(self) -> None:
        while not self._quit.wait(self._health_interval):
            with self._engine_lock:
                if self._quit.is_set():
                    return
                try:
                    self._supervisor.tick()
                except Exception:  # one bad step must not end supervision; the next tick tries again
                    logger.exception("engine supervision step failed; continuing")

    # -- tray and CLI actions --------------------------------------------------------------------

    def snapshot(self) -> CompanionStatus:
        detached = self._relay.detached_task_ids()
        return CompanionStatus(
            engine=self._supervisor.state.value,
            paused=self._relay.paused,
            halted=self._relay.halted,
            kill_switch=self._kill.engaged(),
            active_tasks=self._relay.active_task_ids() + detached,  # an unconfirmed stop still counts as running
            held_approvals=self._relay.held_approval_count(),
            finished_tasks=self._relay.finished_count,
            progress=self._relay.active_progress(),
            unconfirmed_stops=len(detached),
        )

    def pause(self) -> None:
        self._relay.pause()

    def resume(self) -> None:
        self._relay.resume()

    def stop(self) -> None:
        self._relay.stop()

    def take_over(self, task_id: str) -> bool:
        return self._relay.take_over(task_id)

    def take_over_active(self) -> bool:
        ids = self._relay.active_task_ids()
        return bool(ids) and self._relay.take_over(ids[0])

    def open_website(self) -> bool:
        if not self._config.website_url:
            return False
        return bool(self._opener(self._config.website_url))

    def engage_kill_switch(self) -> None:
        """Write the switch before stopping, so no claim can start between the two steps."""
        self._kill.engage()
        self._relay.kill()

    def release_kill_switch(self) -> None:
        self._kill.release()


def _daemon_thread(target: Callable[[], None], name: str) -> threading.Thread:
    # health: allow HX012 -- standalone companion: there is no profile scope to carry into these threads
    return threading.Thread(target=target, name=name, daemon=True)


def build_companion(
    config: CompanionConfig,
    *,
    directory: Path,
    transport: httpx.BaseTransport | None = None,
    keyring_backend: KeyringBackend | None = None,
    spawn: Spawner | None = None,
    opener: Callable[[str], object] = webbrowser.open,
    health_interval: float = HEALTH_INTERVAL_SECONDS,
) -> Companion:
    """Wire the companion from config. ``transport`` and ``spawn`` are injection seams for tests."""
    store = TokenStore(directory, keyring_backend)
    engine_key = _engine_key(store)
    http = httpx.Client(transport=transport, timeout=httpx.Timeout(10.0))
    engine = EngineClient(base_url=config.engine_base_url, api_key=engine_key, http=http)
    supervisor = EngineSupervisor(
        argv=resolve_engine_argv(config.engine_argv),
        health=engine.health,
        spawn=spawn if spawn is not None else make_spawner({"API_SERVER_KEY": engine_key}),
    )
    kill_switch = KillSwitch(directory)
    gate = PermissionGate(CapabilityPolicy(config.capabilities), kill_switch,
                          ApprovalPolicy(config.auto_approve_commands))
    relay = TaskRelay(
        queue=_build_queue(config, directory, store, http),
        engine=engine,
        gate=gate,
        poll_seconds=config.relay_poll_seconds,
    )
    return Companion(
        config=config,
        supervisor=supervisor,
        relay=relay,
        kill_switch=kill_switch,
        directory=directory,
        tray_mode=load_tray_mode(directory),
        opener=opener,
        health_interval=health_interval,
    )


def _engine_key(store: TokenStore) -> str:
    """The engine key is generated once and handed to the engine through its environment."""
    existing = store.load(ENGINE_KEY_ACCOUNT)
    if existing:
        return existing
    key = secrets.token_urlsafe(32)
    store.save(ENGINE_KEY_ACCOUNT, key)
    return key


def _build_queue(config: CompanionConfig, directory: Path, store: TokenStore, http: httpx.Client) -> TaskQueue:
    if config.task_backend == "local":
        path = Path(config.local_tasks_path) if config.local_tasks_path else directory / LOCAL_TASKS_FILE
        return LocalFileTaskQueue(path)
    device = load_device(store)
    if device is None:
        raise CompanionError("this machine is not paired; run `ocade-companion pair <code>` first")
    return SupabaseTaskQueue(
        base_url=config.supabase_url or "",
        publishable_key=config.publishable_key or "",
        device_token=device.token,
        http=http,
    )
