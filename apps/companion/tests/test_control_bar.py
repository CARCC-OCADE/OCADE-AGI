"""The control bar's state machine, headless: no tkinter, no display.

The matrix below covers every combination of the four inputs that change what the bar shows: paused,
halted (STOP), kill switch, and a task being worked on. The invariants hold for all sixteen.
"""

import itertools

import pytest

from companion.controller import CompanionStatus
from companion.control_bar import (
    CONTROLS,
    KEY_TO_ACTION,
    MODE_ACTIONS,
    Action,
    BarState,
    Delegation,
    Modes,
    Phase,
    action_for_key,
    build_view,
    phase_of,
)


def status(*, paused=False, halted=False, kill=False, working=False) -> CompanionStatus:
    return CompanionStatus(
        engine="up", paused=paused, halted=halted, kill_switch=kill,
        active_tasks=("t1",) if working else (), held_approvals=0)


class Host:
    """Records what the bar asked the controller to do. Stands in for ``Companion``."""

    def __init__(self, **state) -> None:
        self.state = status(**state)
        self.calls: list[str] = []

    def snapshot(self) -> CompanionStatus:
        return self.state

    def pause(self) -> None:
        self.calls.append("pause")

    def resume(self) -> None:
        self.calls.append("resume")

    def stop(self) -> None:
        self.calls.append("stop")

    def take_over_active(self) -> bool:
        self.calls.append("take_over")
        return self.state.active_tasks != ()

    def release_kill_switch(self) -> None:
        self.calls.append("kill_off")


MATRIX = list(itertools.product([False, True], repeat=4))  # paused, halted, kill, working


def _id(combo) -> str:
    names = ("paused", "stopped", "kill", "working")
    return "+".join(n for n, on in zip(names, combo) if on) or "idle"


# -- the invariants, across every state ------------------------------------------------------------


@pytest.mark.parametrize("combo", MATRIX, ids=_id)
def test_exactly_one_primary_action_and_it_is_never_repeated_as_secondary(combo):
    view = build_view(status(paused=combo[0], halted=combo[1], kill=combo[2], working=combo[3]), Modes())

    assert view.primary.action not in {c.action for c in view.secondary}
    assert len(view.secondary) <= 2


@pytest.mark.parametrize("combo", MATRIX, ids=_id)
def test_stop_is_always_present_and_its_key_is_always_bound(combo):
    view = build_view(status(paused=combo[0], halted=combo[1], kill=combo[2], working=combo[3]), Modes())

    assert view.stop.action is Action.STOP
    assert action_for_key(view.stop.key) is Action.STOP


@pytest.mark.parametrize("combo", MATRIX, ids=_id)
def test_take_over_is_shown_only_while_a_task_is_active(combo):
    view = build_view(status(paused=combo[0], halted=combo[1], kill=combo[2], working=combo[3]), Modes())
    shown = {view.primary.action, *(c.action for c in view.secondary)}

    assert (Action.TAKE_OVER in shown) == combo[3]


@pytest.mark.parametrize("combo", MATRIX, ids=_id)
def test_every_shown_control_has_a_visible_label_a_hint_and_a_key(combo):
    view = build_view(status(paused=combo[0], halted=combo[1], kill=combo[2], working=combo[3]), Modes())
    shown = [view.stop, view.primary, *view.secondary, *(s.control for s in view.delegation + view.presence)]

    for control in shown:
        assert control.label.strip(), control
        assert control.hint.strip(), control
        assert action_for_key(control.key) is control.action, control


def test_every_action_has_a_unique_key():
    keys = [control.key for control in CONTROLS.values()]
    assert len(keys) == len(set(keys)) == len(Action)
    assert set(KEY_TO_ACTION.values()) == set(Action)


# -- the phase table, named --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("kwargs", "phase", "primary", "secondary"),
    [
        ({}, Phase.IDLE, Action.PAUSE, ()),
        ({"working": True}, Phase.WORKING, Action.TAKE_OVER, (Action.PAUSE,)),
        ({"paused": True}, Phase.PAUSED, Action.RESUME, ()),
        ({"paused": True, "working": True}, Phase.PAUSED, Action.RESUME, (Action.TAKE_OVER,)),
        ({"halted": True}, Phase.STOPPED, Action.RESUME, ()),
        ({"kill": True}, Phase.KILL_SWITCH, Action.KILL_OFF, ()),
        ({"kill": True, "working": True}, Phase.KILL_SWITCH, Action.KILL_OFF, (Action.TAKE_OVER,)),
    ],
    ids=["idle", "working", "paused", "paused-working", "stopped", "kill", "kill-working"],
)
def test_named_phases_show_the_expected_primary_and_secondary(kwargs, phase, primary, secondary):
    s = status(**kwargs)
    view = build_view(s, Modes())

    assert phase_of(s) is phase
    assert view.primary.action is primary
    assert tuple(c.action for c in view.secondary) == secondary


def test_a_stop_that_is_still_paused_shows_resume_and_no_pause():
    view = build_view(status(paused=True, halted=True), Modes())
    assert view.primary.action is Action.RESUME
    assert Action.PAUSE not in {c.action for c in view.secondary}


def test_the_view_status_line_is_the_controller_status_text():
    view = build_view(status(paused=True), Modes())
    assert view.status == "OCADE: paused, engine up, 0 task(s)"


# -- dispatch: what a click or key press does ------------------------------------------------------


@pytest.mark.parametrize(
    ("kwargs", "action", "expected"),
    [
        ({"working": True}, Action.STOP, ["stop"]),
        ({}, Action.PAUSE, ["pause"]),
        ({"paused": True}, Action.RESUME, ["resume"]),
        ({"working": True}, Action.TAKE_OVER, ["take_over"]),
        ({"kill": True}, Action.KILL_OFF, ["kill_off"]),
    ],
)
def test_each_run_action_calls_exactly_one_controller_method(kwargs, action, expected):
    host = Host(**kwargs)
    BarState(host).invoke(action)
    assert host.calls == expected


def test_stop_still_reaches_the_controller_when_the_kill_switch_is_on():
    host = Host(kill=True, working=True)
    BarState(host).invoke(Action.STOP)
    assert host.calls == ["stop"]


@pytest.mark.parametrize("action", sorted(MODE_ACTIONS, key=lambda a: a.value))
def test_mode_actions_change_only_the_local_selection(action):
    host = Host(working=True)
    bar = BarState(host)
    bar.invoke(action)

    assert host.calls == [], "run-mode selections must not reach the controller"
    view = bar.view()
    selected = {s.control.action for s in view.delegation + view.presence if s.selected}
    assert action in selected


def test_a_mode_selection_is_exclusive_within_its_group():
    bar = BarState(Host())
    bar.invoke(Action.SWARM)
    bar.invoke(Action.BACKGROUND)

    assert bar.modes == Modes(delegation=Delegation.SWARM, presence=bar.modes.presence)
    view = bar.view()
    assert [s.selected for s in view.delegation] == [False, True]
    assert [s.selected for s in view.presence] == [False, True]


def test_modes_default_to_standard_and_live():
    view = BarState(Host()).view()
    assert [s.control.action for s in view.delegation if s.selected] == [Action.STANDARD]
    assert [s.control.action for s in view.presence if s.selected] == [Action.LIVE]


# -- keys ------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("keysym", "action"),
    [("Escape", Action.STOP), ("p", Action.PAUSE), ("P", Action.PAUSE), ("r", Action.RESUME),
     ("t", Action.TAKE_OVER), ("k", Action.KILL_OFF), ("1", Action.STANDARD), ("4", Action.BACKGROUND)],
)
def test_keys_map_to_actions(keysym, action):
    assert action_for_key(keysym) is action


@pytest.mark.parametrize("keysym", ["q", "Return", "space", "F1", ""])
def test_unbound_keys_do_nothing(keysym):
    assert action_for_key(keysym) is None
