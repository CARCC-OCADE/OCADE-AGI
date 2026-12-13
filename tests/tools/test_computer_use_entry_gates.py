"""computer_use entry gates: a malformed call, or a turn the user has stopped, has no side effect. Nothing here touches
the OS: the seams that would start the screen, ask for approval or start a backend are replaced by tripwires, so a
call that reaches one of them fails loudly."""

import json
import threading
import time

import pytest

from bots.desktop import lease
from tests.bot_desktop_lease import reset_lease
from tests.computer_use_fakes import NoopBackend, reset_backend
from tools.computer_use import cua_backend, tool
from tools.computer_use.backend import ActionResult
from tools.context import set_interrupt


def _tripwire(name):
    def trip(*_args, **_kwargs):
        raise AssertionError(f"{name} must not run for a call that is refused at entry")
    return trip


@pytest.fixture
def no_side_effects(monkeypatch):
    monkeypatch.setattr(tool, "_new_backend", _tripwire("backend start"))
    monkeypatch.setattr(tool, "_request_approval", _tripwire("approval prompt"))
    monkeypatch.setattr("bots.desktop.runtime.ensure_started_for_tool", _tripwire("bot desktop start"))
    yield


def _call(args):
    return json.loads(tool.handle_computer_use(args, session_id="entry-gate-test"))


@pytest.mark.parametrize(("args", "code", "fragment"), [
    ({"action": "teleport"}, "unknown_action", "unknown action"),
    ({"action": "hotkey", "keys": "cmd+s"}, "unknown_action", "did you mean 'key'"),
    ({"action": "click", "coordinate": "100,200"}, "invalid_argument", "`coordinate`"),
    ({"action": "click", "coordinate": [True, 5]}, "invalid_argument", "`coordinate`"),
    ({"action": "click", "coordinate": [10, 20, 30]}, "invalid_argument", "`coordinate`"),
    ({"action": "click", "element": 0}, "invalid_argument", "`element`"),
    ({"action": "click", "button": "side"}, "invalid_argument", "`button`"),
    ({"action": "scroll", "amount": "3"}, "invalid_argument", "`amount`"),
    ({"action": "scroll", "direction": "diagonal"}, "invalid_argument", "`direction`"),
    ({"action": "wait", "seconds": 60}, "invalid_argument", "`seconds`"),
    ({"action": "wait", "seconds": float("nan")}, "invalid_argument", "`seconds`"),
    ({"action": "capture", "mode": "bogus"}, "invalid_argument", "`mode`"),
    ({"action": "type"}, "invalid_argument", "requires `text`"),
    ({"action": "key", "keys": ""}, "invalid_argument", "`keys` must be"),
    ({"action": "set_value", "element": 3}, "invalid_argument", "requires `value`"),
    ({"action": "focus_app"}, "invalid_argument", "requires `app`"),
    ({"action": "drag", "from_element": 1}, "invalid_argument", "drag requires"),
    ({"action": "click", "delivery_mode": "sneaky"}, "invalid_argument", "`delivery_mode`"),
])
def test_malformed_call_is_refused_before_any_side_effect(no_side_effects, args, code, fragment):
    payload = _call(args)

    assert payload["ok"] is False
    assert payload["code"] == code
    assert fragment in payload["error"]


def test_focus_app_without_app_is_refused_before_the_approval_prompt(no_side_effects):
    # Before this gate the approval prompt came first, so the user was asked to approve a call that could not run.
    assert _call({"action": "focus_app", "raise_window": True})["code"] == "invalid_argument"


def test_stop_request_refuses_the_call_before_any_side_effect(no_side_effects):
    set_interrupt(True)
    try:
        payload = _call({"action": "capture"})
    finally:
        set_interrupt(False)

    assert payload["ok"] is False
    assert payload["code"] == "interrupted"


def test_wait_ends_promptly_when_the_turn_is_stopped():
    backend = cua_backend.CuaDriverBackend()
    me = threading.get_ident()
    stopper = threading.Timer(0.3, set_interrupt, args=(True, me))
    stopper.start()
    try:
        started = time.monotonic()
        result = backend.wait(30.0)
        elapsed = time.monotonic() - started
    finally:
        stopper.cancel()
        set_interrupt(False)

    assert result.ok is False
    assert result.code == "interrupted"
    assert elapsed < 5.0, f"a 30s wait held a stopped turn for {elapsed:.1f}s"


def test_plain_wait_still_completes():
    result = cua_backend.CuaDriverBackend().wait(0.05)

    assert result.ok is True
    assert result.action == "wait"


def test_interrupted_result_stops_the_ladder_instead_of_escalating():
    verdict = tool._classify_action_result(ActionResult(ok=False, action="wait", code="interrupted"))

    assert verdict["decision"] == "stop"
    assert "escalate" not in json.dumps(verdict)


class _TakeoverDuringInput(NoopBackend):
    """A click that lands while a human takes over and hands the desktop back."""

    def click(self, **kw):
        lease.acquire("human")
        lease.release("human")
        return ActionResult(ok=True, action="click", effect="confirmed")


def test_input_result_produced_across_a_takeover_is_discarded(monkeypatch):
    reset_backend()
    reset_lease()
    try:
        monkeypatch.setattr(tool, "_new_backend", lambda mode: _TakeoverDuringInput())
        monkeypatch.setattr(tool, "_request_approval", lambda *a, **k: None)
        payload = json.loads(tool.handle_computer_use({"action": "click", "coordinate": [1, 1]},
                                                      session_id="fence-input"))
    finally:
        reset_backend()
        reset_lease()

    # The click may have landed, but the result is not returned: it was produced during the human's turn.
    assert payload["code"] == "human_has_control"
    assert payload["ok"] is False
    assert "verdict" not in payload and "effect" not in payload
