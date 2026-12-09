"""End-to-end: the companion against a local mock engine and a local mock device-tasks server.

Everything is real HTTP on 127.0.0.1: pairing, the relay thread polling the task queue, the engine
client streaming run events, and the STOP action taken from the tray's menu table. Only the two
servers are doubles (``servers.py``); the engine process is replaced by ``MockEngine``.

Scenario, in order:

1. Pair with the 6-digit code; the device token is stored and accepted by the queue.
2. The website queues one task. The relay claims it and starts one engine run.
3. The engine reports progress; the companion shows it locally and reports the task RUNNING.
4. The run finishes; the result is reported as COMPLETED with the engine's output.
5. A second task runs, and a STOP from the tray menu arrives mid-run. The run is stopped on the
   engine, the task is reported STOPPED, and nothing else is claimed until resume.

STOP is local: the device-tasks contract has no server-to-device stop signal, so the test drives it
the way the user does, through the tray menu entry.
"""

import importlib.util
import time
from collections.abc import Callable, Iterator
from pathlib import Path

import httpx
import pytest

from companion.config import CompanionConfig
from companion.controller import Companion, build_companion
from companion.pairing import PairingClient, enroll, load_device
from companion.token_store import ENGINE_KEY_ACCOUNT, TokenStore
from companion.tray import menu_entries
from servers import MockDeviceTasks, MockEngine, make_loopback_tls
from support import ENGINE_KEY, MemoryKeyring

_TRAY_MODULES = ("pystray", "PIL")
_MISSING_EXTRA = [name for name in _TRAY_MODULES if importlib.util.find_spec(name) is None]
# find_spec only: importing pystray raises (not ImportError) on a machine with no display.
pytestmark = pytest.mark.skipif(
    bool(_MISSING_EXTRA),
    reason=(
        "optional [tray] extra not installed (missing: "
        f"{', '.join(_MISSING_EXTRA) or 'none'}); install it with: pip install -e .[tray]"
    ),
)

PAIRING_CODE = "482913"
PUBLISHABLE_KEY = "pk-e2e-test"
PROGRESS_NOW = ("terminal finished",)  # the last engine step in the scripted run, see servers.MockEngine
WAIT_SECONDS = 10.0


class _Child:
    """Stands in for the engine process; the engine itself is the MockEngine on its own port."""

    def poll(self):
        return None

    def signal_tree(self, *, force: bool) -> None:
        pass

    def wait(self, timeout: float | None = None) -> int:
        return 0


def _wait_for(predicate: Callable[[], bool], what: str) -> None:
    deadline = time.monotonic() + WAIT_SECONDS
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.02)
    raise AssertionError(f"timed out after {WAIT_SECONDS}s waiting for: {what}")


def _holds_for(predicate: Callable[[], bool], what: str, seconds: float = 0.3) -> None:
    """Assert ``predicate`` stays true for the whole window, polling so a late event is seen."""
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        assert predicate(), f"stopped holding while checking: {what}"
        time.sleep(0.02)  # health: allow HX013 -- a negative claim has no condition to wait for; the window is the check
    assert predicate(), f"does not hold: {what}"


def _tray_action(companion: Companion, label: str) -> None:
    """Click a tray menu entry by its label, honouring its enabled rule."""
    entry = next(e for e in menu_entries(companion) if e.label == label)
    assert entry.enabled(companion.snapshot()), f"tray entry {label!r} is disabled"
    entry.action()


@pytest.fixture
def stack(state_dir: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[Companion, MockDeviceTasks, MockEngine, MemoryKeyring]]:
    # Loopback must bypass any HTTP proxy the host sets, or the companion would reach the mocks through it.
    monkeypatch.setenv("NO_PROXY", "127.0.0.1,localhost")
    monkeypatch.setenv("no_proxy", "127.0.0.1,localhost")
    # The device-tasks double serves https (Supabase is https-only); the companion trusts its test certificate.
    tls, cert = make_loopback_tls(tmp_path)
    monkeypatch.setenv("SSL_CERT_FILE", str(cert))

    keyring_backend = MemoryKeyring()
    device = MockDeviceTasks(publishable_key=PUBLISHABLE_KEY, pairing_code=PAIRING_CODE, tls=tls)
    engine = MockEngine(api_key=ENGINE_KEY)
    device.start()
    engine.start()

    store = TokenStore(state_dir, keyring_backend)
    store.save(ENGINE_KEY_ACCOUNT, ENGINE_KEY)  # the engine and the companion share this key, as in a real install

    # Step 1: pair with the website code through the companion's own pairing client.
    with httpx.Client(timeout=httpx.Timeout(5.0)) as http:
        client = PairingClient(base_url=device.base_url, publishable_key=PUBLISHABLE_KEY, http=http,
                               device_name="e2e-machine", platform="linux")
        enroll(PAIRING_CODE, client=client, store=store)
    paired = load_device(store)
    assert paired is not None and device.device_for(paired.token) == paired.device_id

    config = CompanionConfig(
        task_backend="supabase",
        supabase_url=device.base_url,
        publishable_key=PUBLISHABLE_KEY,
        engine_base_url=engine.base_url,
        relay_poll_seconds=0.05,
    )
    companion = build_companion(
        config, directory=state_dir, keyring_backend=keyring_backend,
        spawn=lambda argv: _Child(), health_interval=0.05,
    )
    companion.start()
    try:
        yield companion, device, engine, keyring_backend
    finally:
        engine.close_all()  # end any open event stream so no relay read stays blocked
        companion.quit()
        engine.close()
        device.close()


def test_task_reports_progress_and_result(stack) -> None:
    companion, device, engine, _ = stack
    prompt = "summarise the downloads folder"
    device.enqueue("task-result", "chat.run", prompt)

    # Steps 2-3: claimed, one engine run started with the task's prompt, progress reported.
    _wait_for(lambda: device.status("task-result") == "running", "task reported RUNNING")
    run_ids = engine.run_ids()
    assert len(run_ids) == 1
    assert engine.run_state(run_ids[0]).prompt == prompt
    _wait_for(lambda: companion.snapshot().progress == PROGRESS_NOW, "engine progress shown in the companion")
    assert companion.snapshot().active_tasks == ("task-result",)

    # Step 4: the run finishes and the result is reported.
    engine.finish(run_ids[0], "3 files checked")
    _wait_for(lambda: device.status("task-result") == "completed", "task reported COMPLETED")
    row = device.snapshot("task-result")
    assert row.reason == "3 files checked"
    assert row.history == ["queued", "claimed", "running", "completed"]
    # The run's steps reached the website through the queue, in the order the engine reported them.
    assert [(kind, text) for _, kind, text in device.progress["task-result"]] == [
        ("status", "run started"),
        ("tool", "using terminal"),
        ("message", "reading the downloads folder"),
        ("tool", "terminal finished"),
    ]
    assert companion.snapshot().active_tasks == ()
    assert companion.snapshot().finished_tasks == 1


def test_stop_halts_a_running_task_and_reports_stopped(stack) -> None:
    companion, device, engine, _ = stack
    device.enqueue("task-stop", "chat.run", "tidy the desktop")
    _wait_for(lambda: device.status("task-stop") == "running", "task reported RUNNING")
    run_id = engine.run_ids()[0]
    _wait_for(lambda: companion.snapshot().progress == PROGRESS_NOW, "engine progress shown in the companion")

    # Step 5: STOP from the tray menu while the run is in progress.
    _tray_action(companion, "STOP")

    _wait_for(lambda: device.status("task-stop") == "stopped", "task reported STOPPED")
    row = device.snapshot("task-stop")
    assert row.reason == "stopped from the companion"
    assert row.history == ["queued", "claimed", "running", "stopped"]

    # The relay reports STOPPED before it asks the engine to stop, so wait for the engine side too.
    _wait_for(lambda: engine.stop_requests == [run_id], "engine asked to stop the run")
    state = engine.run_state(run_id)
    assert state is not None and state.stopped and state.closed
    assert [f["event"] for f in state.frames][-1] == "run.cancelled"

    snap = companion.snapshot()
    assert snap.halted and snap.active_tasks == () and snap.held_approvals == 0

    # The task stays stopped: the engine's late terminal event is not reported over it.
    _holds_for(lambda: device.snapshot("task-stop").history == ["queued", "claimed", "running", "stopped"],
               "task-stop stays stopped")
    assert device.refused_transitions == []

    # Until resume, STOP refuses new claims: a task queued now is not picked up.
    device.enqueue("task-after-stop", "chat.run", "should not start")
    _holds_for(lambda: device.status("task-after-stop") == "queued", "task-after-stop stays queued")
    assert len(engine.run_ids()) == 1
