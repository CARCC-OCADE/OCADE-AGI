"""Post-task tray mode: the persisted setting, its default, and the visibility rule for both modes."""

import json

import pytest

from companion.__main__ import main
from companion.errors import ConfigError
from companion.tray_mode import TRAY_MODE_FILE, TrayMode, TrayVisibility, load_tray_mode, save_tray_mode


def test_a_missing_file_means_auto_hide(state_dir):
    assert load_tray_mode(state_dir) is TrayMode.AUTO_HIDE


@pytest.mark.parametrize("mode", list(TrayMode))
def test_the_mode_round_trips_through_the_local_file(state_dir, mode):
    save_tray_mode(state_dir, mode)

    assert load_tray_mode(state_dir) is mode
    assert json.loads((state_dir / TRAY_MODE_FILE).read_text(encoding="utf-8")) == {"mode": mode.value}


@pytest.mark.parametrize("body", ["not json", "[1, 2]", '{"mode": "sometimes"}', '{"mode": true}', "{}"])
def test_a_broken_or_unknown_setting_is_an_error_not_a_silent_default(state_dir, body):
    state_dir.mkdir(parents=True, exist_ok=True)
    (state_dir / TRAY_MODE_FILE).write_text(body, encoding="utf-8")

    with pytest.raises(ConfigError):
        load_tray_mode(state_dir)


def test_auto_hide_leaves_the_tray_after_a_task_and_returns_when_the_next_one_starts():
    view = TrayVisibility()
    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=0, finished_tasks=0) is True, "shown at start"

    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=1, finished_tasks=0) is True, "shown while running"
    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=0, finished_tasks=1) is False, "gone after the task"
    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=0, finished_tasks=1) is False, "stays gone when idle"
    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=1, finished_tasks=1) is True, "back for the next task"


def test_auto_hide_also_hides_for_a_task_that_started_and_ended_between_refreshes():
    view = TrayVisibility()
    view.update(mode=TrayMode.AUTO_HIDE, active_tasks=0, finished_tasks=0)

    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=0, finished_tasks=1) is False


def test_always_on_stays_visible_after_every_task_until_disabled():
    view = TrayVisibility()

    for finished in (1, 2, 3):
        assert view.update(mode=TrayMode.ALWAYS_ON, active_tasks=0, finished_tasks=finished) is True

    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=0, finished_tasks=3) is True, (
        "switching to auto-hide while idle leaves the icon as it is until the next task ends")
    assert view.update(mode=TrayMode.AUTO_HIDE, active_tasks=0, finished_tasks=4) is False


def test_the_cli_sets_the_mode_and_status_reports_it(state_dir, capsys):
    assert main(["tray-mode", "always-on"]) == 0
    assert load_tray_mode(state_dir) is TrayMode.ALWAYS_ON

    assert main(["status"]) == 0
    assert "tray mode: always-on" in capsys.readouterr().out

    assert main(["tray-mode", "auto-hide"]) == 0
    assert load_tray_mode(state_dir) is TrayMode.AUTO_HIDE
