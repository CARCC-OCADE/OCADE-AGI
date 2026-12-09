"""The floating control bar as data: which controls show, what they say, and what a click does.

Nothing here imports tkinter. ``floating_bar.py`` renders a ``BarView`` and forwards clicks and key
presses to ``BarState.invoke``, so the whole state machine runs headless and is tested without a display.

Rules the view follows (copy and rationale in ``docs/companion-ux.md``):

- STOP is always shown, and always does something.
- Exactly one primary action is shown: the one most likely wanted now. Its phase decides which.
- A control that does nothing in the current phase is left out, rather than shown disabled.
- Every control has a visible label, a one-line hint and a key.
"""

from collections.abc import Callable
from dataclasses import dataclass, replace
from enum import Enum
from typing import Protocol

from companion.controller import CompanionStatus, status_text


class Phase(str, Enum):
    """What the companion is doing, in precedence order: the first matching phase wins."""

    KILL_SWITCH = "kill_switch"
    STOPPED = "stopped"
    PAUSED = "paused"
    WORKING = "working"
    IDLE = "idle"


class Action(str, Enum):
    STOP = "stop"
    PAUSE = "pause"
    RESUME = "resume"
    TAKE_OVER = "take_over"
    KILL_OFF = "kill_off"
    STANDARD = "standard"
    SWARM = "swarm"
    LIVE = "live"
    BACKGROUND = "background"


class Delegation(str, Enum):
    STANDARD = "standard"
    SWARM = "swarm"


class Presence(str, Enum):
    LIVE = "live"
    BACKGROUND = "background"


MODE_ACTIONS = frozenset({Action.STANDARD, Action.SWARM, Action.LIVE, Action.BACKGROUND})


@dataclass(frozen=True)
class Modes:
    """The two run-mode selections. Local only: no engine field carries them yet."""

    delegation: Delegation = Delegation.STANDARD
    presence: Presence = Presence.LIVE


@dataclass(frozen=True)
class Control:
    action: Action
    label: str
    key: str  # the Tk keysym: "Escape" or a single lowercase character
    hint: str


CONTROLS: dict[Action, Control] = {
    Action.STOP: Control(
        Action.STOP, "STOP", "Escape",
        "Stop the running task now. New tasks wait until you press Resume."),
    Action.PAUSE: Control(
        Action.PAUSE, "Pause", "p",
        "Hold approval requests until you resume. New tasks can still start."),
    Action.RESUME: Control(
        Action.RESUME, "Resume", "r",
        "Send held approvals and accept new tasks again."),
    Action.TAKE_OVER: Control(
        Action.TAKE_OVER, "Take Over", "t",
        "Stop the agent's run here and mark the task handed over to you."),
    Action.KILL_OFF: Control(
        Action.KILL_OFF, "Turn kill switch off", "k",
        "Let tasks and approvals run again."),
    Action.STANDARD: Control(
        Action.STANDARD, "Standard", "1",
        "Use the routing settings as they are."),
    Action.SWARM: Control(
        Action.SWARM, "Swarm", "2",
        "Let Swarm choose the model for each subagent."),
    Action.LIVE: Control(
        Action.LIVE, "Live", "3",
        "Show each approval request in the bar as it arrives."),
    Action.BACKGROUND: Control(
        Action.BACKGROUND, "Background", "4",
        "Keep approval requests out of the way until you open the bar."),
}

PRIMARY_BY_PHASE: dict[Phase, Action] = {
    Phase.KILL_SWITCH: Action.KILL_OFF,
    Phase.STOPPED: Action.RESUME,
    Phase.PAUSED: Action.RESUME,
    Phase.WORKING: Action.TAKE_OVER,
    Phase.IDLE: Action.PAUSE,
}
KEY_TO_ACTION: dict[str, Action] = {control.key: control.action for control in CONTROLS.values()}


def phase_of(status: CompanionStatus) -> Phase:
    if status.kill_switch:
        return Phase.KILL_SWITCH
    if status.halted:
        return Phase.STOPPED
    if status.paused:
        return Phase.PAUSED
    if status.active_tasks:
        return Phase.WORKING
    return Phase.IDLE


def action_for_key(keysym: str) -> Action | None:
    """Map a key press to its action. Single letters match either case; named keys match exactly."""
    key = keysym if len(keysym) > 1 else keysym.lower()
    return KEY_TO_ACTION.get(key)


@dataclass(frozen=True)
class Segment:
    control: Control
    selected: bool


@dataclass(frozen=True)
class BarView:
    status: str
    stop: Control
    primary: Control
    secondary: tuple[Control, ...]
    delegation: tuple[Segment, ...]
    presence: tuple[Segment, ...]


def build_view(status: CompanionStatus, modes: Modes) -> BarView:
    phase = phase_of(status)
    primary = CONTROLS[PRIMARY_BY_PHASE[phase]]
    running = phase in (Phase.IDLE, Phase.WORKING)
    candidates = (
        (Action.PAUSE, running),
        (Action.TAKE_OVER, bool(status.active_tasks)),
    )
    secondary = tuple(
        CONTROLS[action] for action, relevant in candidates if relevant and action != primary.action)
    return BarView(
        status=status_text(status),
        stop=CONTROLS[Action.STOP],
        primary=primary,
        secondary=secondary,
        delegation=tuple(
            Segment(CONTROLS[a], selected=a.value == modes.delegation.value)
            for a in (Action.STANDARD, Action.SWARM)),
        presence=tuple(
            Segment(CONTROLS[a], selected=a.value == modes.presence.value)
            for a in (Action.LIVE, Action.BACKGROUND)),
    )


class BarHost(Protocol):
    """The part of the controller the bar drives. ``Companion`` satisfies it."""

    def snapshot(self) -> CompanionStatus: ...
    def pause(self) -> None: ...
    def resume(self) -> None: ...
    def stop(self) -> None: ...
    def take_over_active(self) -> bool: ...
    def release_kill_switch(self) -> None: ...


_RUN_ACTIONS: dict[Action, Callable[[BarHost], object]] = {
    Action.STOP: lambda host: host.stop(),
    Action.PAUSE: lambda host: host.pause(),
    Action.RESUME: lambda host: host.resume(),
    Action.TAKE_OVER: lambda host: host.take_over_active(),
    Action.KILL_OFF: lambda host: host.release_kill_switch(),
}


class BarState:
    """The bar's own state: the run-mode selections, plus the host it drives."""

    def __init__(self, host: BarHost, modes: Modes | None = None) -> None:
        self._host = host
        self.modes = modes or Modes()

    def view(self) -> BarView:
        return build_view(self._host.snapshot(), self.modes)

    def invoke(self, action: Action) -> None:
        if action in MODE_ACTIONS:
            self.modes = _select_mode(self.modes, action)
            return
        _RUN_ACTIONS[action](self._host)


def _select_mode(modes: Modes, action: Action) -> Modes:
    if action in (Action.STANDARD, Action.SWARM):
        return replace(modes, delegation=Delegation(action.value))
    return replace(modes, presence=Presence(action.value))
