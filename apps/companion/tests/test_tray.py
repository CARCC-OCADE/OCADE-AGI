"""Tray menu table: every entry calls one controller method, and its enabled rule follows the status.

The menu is built from ``menu_entries`` without importing pystray, so these run on a headless machine.
"""

import httpx

from companion.config import CompanionConfig
from companion.controller import CompanionStatus, build_companion, status_text
from companion.queue import LocalFileTaskQueue
from companion.token_store import ENGINE_KEY_ACCOUNT, TokenStore
from companion.tray import menu_entries, refresh_once
from companion.tray_mode import TrayMode, TrayVisibility, load_tray_mode
from support import ENGINE_KEY, FakeEngine, MemoryKeyring, terminal_event


class _Proc:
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


class FakeIcon:
    """Stands in for the pystray icon: records the visibility and menu refreshes."""

    def __init__(self) -> None:
        self.visible = True
        self.icon = None
        self.menu_updates = 0

    def update_menu(self) -> None:
        self.menu_updates += 1


def _companion(state_dir, engine: FakeEngine | None = None, **config):
    backend = MemoryKeyring()
    TokenStore(state_dir, backend).save(ENGINE_KEY_ACCOUNT, ENGINE_KEY)
    return build_companion(
        CompanionConfig(**config), directory=state_dir, keyring_backend=backend,
        transport=httpx.MockTransport((engine or FakeEngine()).handler), spawn=lambda argv: _Proc(),
        opener=lambda url: True, health_interval=0.01)


def _run_one_task(companion, engine: FakeEngine, queue: LocalFileTaskQueue, run_id: str, task_id: str) -> None:
    """Queue a task, start it, let the engine finish it. The relay is driven directly, not on its thread."""
    engine.script(run_id, [terminal_event("run.completed", seq=1)])
    queue.add_task(task_id, "chat.run", "hi")
    companion._relay.poll_once()
    companion._relay.pump()


def _entry(companion, label):
    return next(entry for entry in menu_entries(companion) if entry.label == label)


def test_kill_switch_entry_engages_the_switch_and_release_undoes_it(state_dir):
    companion = _companion(state_dir)
    kill, release = _entry(companion, "Kill switch"), _entry(companion, "Release kill switch")

    assert kill.enabled(companion.snapshot()) is True
    assert release.enabled(companion.snapshot()) is False

    kill.action()

    assert companion.snapshot().kill_switch
    assert kill.enabled(companion.snapshot()) is False
    assert release.enabled(companion.snapshot()) is True

    release.action()

    assert not companion.snapshot().kill_switch


def test_the_status_line_shows_the_latest_engine_step():
    status = CompanionStatus(engine="up", paused=False, halted=False, kill_switch=False,
                             active_tasks=("t1",), held_approvals=0, progress=("using web_search",))

    assert status_text(status).endswith("1 task(s), now: using web_search")


def test_a_run_whose_stop_is_unconfirmed_is_shown_as_running_until_it_is_confirmed(state_dir):
    companion = _companion(state_dir)
    companion._relay._detached["run-1"] = "t1"  # a stop the engine has not confirmed

    status = companion.snapshot()

    assert status.active_tasks == ("t1",)
    assert status.unconfirmed_stops == 1
    assert "1 stop(s) not confirmed" in status_text(status)


def test_keep_tray_visible_toggles_the_persisted_mode_and_shows_as_checked(state_dir):
    companion = _companion(state_dir)
    keep = _entry(companion, "Keep tray visible")
    assert companion.tray_mode is TrayMode.AUTO_HIDE
    assert keep.checked(companion.snapshot()) is False

    keep.action()

    assert companion.tray_mode is TrayMode.ALWAYS_ON
    assert keep.checked(companion.snapshot()) is True
    assert load_tray_mode(state_dir) is TrayMode.ALWAYS_ON, "the choice survives a restart"
    assert _companion(state_dir).tray_mode is TrayMode.ALWAYS_ON


def test_auto_hide_mode_hides_the_icon_after_a_task_and_shows_it_for_the_next(state_dir):
    engine = FakeEngine()
    companion = _companion(state_dir, engine)
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    icon, visibility = FakeIcon(), TrayVisibility()
    refresh_once(icon, companion, visibility)
    assert icon.visible is True, "the icon is there at start"

    for run_id, task_id in (("run-1", "t1"), ("run-2", "t2")):
        queue.add_task(task_id, "chat.run", "hi")
        companion._relay.poll_once()  # the task starts
        refresh_once(icon, companion, visibility)
        assert icon.visible is True, f"shown while {task_id} runs"

        engine.script(run_id, [terminal_event("run.completed", seq=1)])
        companion._relay.pump()  # the task ends
        refresh_once(icon, companion, visibility)
        assert icon.visible is False, f"the icon leaves the tray after {task_id}"


def test_a_task_that_starts_and_ends_between_refreshes_still_hides_the_icon(state_dir):
    engine = FakeEngine()
    companion = _companion(state_dir, engine)
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    icon, visibility = FakeIcon(), TrayVisibility()
    refresh_once(icon, companion, visibility)
    assert icon.visible is True

    _run_one_task(companion, engine, queue, "run-1", "t1")  # no refresh ever saw it running

    refresh_once(icon, companion, visibility)
    assert icon.visible is False


def test_always_on_mode_keeps_the_icon_through_every_task(state_dir):
    engine = FakeEngine()
    companion = _companion(state_dir, engine)
    companion.set_tray_mode(TrayMode.ALWAYS_ON)
    queue = LocalFileTaskQueue(state_dir / "tasks.json")
    icon, visibility = FakeIcon(), TrayVisibility()

    for run_id, task_id in (("run-1", "t1"), ("run-2", "t2")):
        _run_one_task(companion, engine, queue, run_id, task_id)
        refresh_once(icon, companion, visibility)
        assert icon.visible is True, f"always-on keeps the icon after {task_id}"
    assert icon.menu_updates == 2
