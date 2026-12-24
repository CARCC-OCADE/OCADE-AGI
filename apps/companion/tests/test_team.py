"""Swarm mode: the Supervisor's parts run, a failed part goes to the advisor, and the monitor has the last word."""

from __future__ import annotations

import threading

import pytest

from ocade_companion import agent, team, tools


def test_parts_run_then_advisor_and_monitor(monkeypatch):
    calls, reports = [], []

    def fake_call(route, body, token=""):
        if route == "plan":
            return {"parts": [{"goal": "write notes", "screen": False}, {"goal": "open the sheet"}]}
        reports.append(body)
        return {}

    def fake_work(token, task_id, goal, run=None, log=print, role=""):
        calls.append((role, goal.splitlines()[0], tools.INPUT._is_owned()))
        return ("failed", "no excel") if goal.splitlines()[0] == "open the sheet" else ("done", f"{role} ok")

    monkeypatch.setattr(team, "call", fake_call)
    monkeypatch.setattr(team, "work", fake_work)
    status, result = team.run_team("tok", {"id": "t1", "goal": "big goal"})
    assert (status, result) == ("done", "Monitor ok")
    roles = {c[0]: c for c in calls}
    assert roles["Worker 1"][2] is False  # agents work in the background: nobody holds the real mouse
    assert roles["Worker 2"][2] is False
    assert roles["Advisor"][1].startswith("Worker 2 could not finish")
    assert calls[-1][0] == "Monitor"
    assert reports[0]["entry"]["note"] == "Supervisor · Split into 2 parts"
    assert reports[1]["entry"]["note"] == "Advisor · No conflicts"
    notes = [r["entry"]["note"] for r in reports]
    assert "Worker 1 · Done" in notes and any(n.startswith("Advisor · Checked Worker 1 (") for n in notes)
    assert "Advisor · Taking over Worker 2's part" in notes  # while it works, the others are not waited on


def test_single_part_runs_as_one_agent(monkeypatch):
    monkeypatch.setattr(team, "call", lambda route, body, token="": {"parts": [{"goal": "x"}]})
    monkeypatch.setattr(team, "work", lambda token, task_id, goal, run=None, log=print, role="": ("done", goal + role))
    assert team.run_team("tok", {"id": "t", "goal": "whole"}) == ("done", "whole")


def test_screen_actions_wait_while_the_person_types(tmp_path, monkeypatch):
    from ocade_companion import client

    monkeypatch.setattr(client, "config_dir", lambda: tmp_path)
    (tmp_path / "typing").touch()
    monkeypatch.setattr(tools, "TYPING_PAUSE", 0.3)
    done = threading.Event()
    monkeypatch.setitem(tools.ACTIONS, "press_keys", lambda keys: done.set() or "pressed")
    import time

    start = time.monotonic()
    assert tools.run("press_keys", {"keys": ["a"]}) == (True, "pressed")
    assert time.monotonic() - start >= 0.25


def test_unchanged_screenshot_is_reported_to_the_planner(monkeypatch):
    from ocade_companion import agent

    sent = []

    def plan(token, task_id, contents):
        sent.append(contents[-1])
        if len(sent) > 2:
            return {"parts": [{"functionCall": {"name": "finish", "args": {"summary": "ok"}}}]}
        return {"parts": [{"functionCall": {"name": "screenshot", "args": {"path": "s"}}}]}

    monkeypatch.setattr(agent, "_plan", plan)
    monkeypatch.setattr(agent, "call", lambda *a, **k: {})
    monkeypatch.setattr(agent.tools, "preview", lambda path: "same")
    monkeypatch.setattr(agent.approve, "decide", lambda *a: "allow")
    monkeypatch.setattr(agent.tools, "run", lambda name, args: (True, "saved"))
    status, _ = agent.work("t", "id", "goal", run=None, log=lambda *_: None)
    texts = [[p.get("text", "") for p in c["parts"]] for c in sent[1:]]
    assert status == "done"
    assert not any("identical" in t for t in texts[0])
    assert any("identical" in t for t in texts[1])


def test_parts_that_share_a_resource_never_overlap(monkeypatch):
    """Ten workers run at once, but the two that both edit budget.docx take turns on it."""
    active, peak, overlap = set(), [0], []
    guard = threading.Lock()
    parts = [{"goal": f"part {i}", "screen": False, "uses": ["Budget.docx"] if i < 2 else [f"file{i}"]} for i in range(10)]

    def fake_call(route, body, token=""):
        return {"parts": parts} if route == "plan" else {}

    def fake_work(token, task_id, goal, run=None, log=print, role=""):
        with guard:
            if goal in ("part 0", "part 1") and ({"part 0", "part 1"} & active):
                overlap.append(goal)
            active.add(goal)
            peak[0] = max(peak[0], len(active))
        threading.Event().wait(0.05)  # health: allow HX013 -- each part must take some time for overlaps to show
        with guard:
            active.discard(goal)
        return "done", role

    monkeypatch.setattr(team, "call", fake_call)
    monkeypatch.setattr(team, "work", fake_work)
    assert team.run_team("tok", {"id": "t", "goal": "g"})[0] == "done"
    assert overlap == []
    assert peak[0] >= 8  # the other workers ran in parallel


def test_parts_filling_one_workbook_run_together():
    """Names, phones and salaries for one sheet are three parts at once, not one after another."""
    parts = [{"goal": g, "uses": ["Staff.xlsx", "LibreOffice", "notes.txt"]} for g in ("names", "phones", "salaries")]
    assert team.shared(parts) == {"notes.txt": [1, 2, 3]}
    assert team.shared([{"goal": g, "uses": ["Staff.xlsx"]} for g in ("names", "phones")]) == {}


def test_advisor_review_names_shared_resources():
    parts = [{"goal": "a", "uses": ["Report.docx"]}, {"goal": "b", "uses": ["report.docx "]}, {"goal": "c", "screen": False}]
    assert team.shared(parts) == {"report.docx": [1, 2]}
    assert team._review(parts) == ["report.docx: parts 1, 2 take turns"]  # nobody uses the real mouse


def _allow_real_mouse(tmp_path):
    (tmp_path / "settings.json").write_text('{"swarm_real_mouse": true}')


def test_real_mouse_only_when_the_person_allows_it(_settings, monkeypatch):
    parts = [{"goal": "a", "uses": ["Report.docx"]}, {"goal": "b", "uses": ["report.docx"]}]
    _allow_real_mouse(_settings)
    assert team._review(parts)[-1] == "mouse and keyboard: parts 1, 2 take turns"
    held = []
    monkeypatch.setattr(team, "work", lambda *a, **k: held.append(tools.INPUT._is_owned()) or ("done", ""))
    team._agent("Worker 1", "tok", "t", "g", print)
    assert held == [True]


def test_swarm_agents_never_take_the_persons_mouse(_settings, monkeypatch):
    pressed = []
    monkeypatch.setitem(tools.ACTIONS, "click", lambda **a: pressed.append(a) or "clicked")
    tools.set_agent("Worker 3", team.COLOURS["Worker 3"], background=True)
    try:
        ok, out = tools.run("click", {"x": 5, "y": 5})
        assert not ok and "invoke" in out and pressed == []
        _allow_real_mouse(_settings)
        assert tools.run("click", {"x": 5, "y": 5}) == (True, "clicked")
    finally:
        tools.set_agent("", "")
    assert tools.run("click", {"x": 1, "y": 1}) == (True, "clicked")  # a single agent still may


def test_background_only_tasks_never_take_the_front_window_or_the_mouse(monkeypatch):
    taken = []
    for name in tools.SCREEN:
        monkeypatch.setitem(tools.ACTIONS, name, lambda name=name, **_: taken.append(name) or "done")
    tried = iter([{"functionCall": {"name": name, "args": {}}} for name in sorted(tools.SCREEN)] + [{"functionCall": {"name": "finish", "args": {"summary": "ok"}}}])
    monkeypatch.setattr(agent, "_plan", lambda *_: {"role": "model", "parts": [next(tried)]})
    monkeypatch.setattr(agent, "call", lambda *_a, **_k: {})
    monkeypatch.setattr(agent.approve, "decide", lambda *_: "allow")
    agent.run_task("t", {"id": "quiet", "goal": "g", "permission": "full", "background": True}, log=lambda *_: None)
    assert taken == [] and "quiet" not in tools.QUIET


def test_cursor_glides_to_the_control_invoke_pressed(_settings, monkeypatch):
    import json

    from ocade_companion import screen

    monkeypatch.setitem(tools.ACTIONS, "invoke", lambda **a: screen._act(_Control("Save"), "click", ""))
    tools.set_agent("Worker 4", team.COLOURS["Worker 4"], background=True)
    try:
        assert tools.run("invoke", {"name": "Save"}) == (True, "click Button 'Save'")
    finally:
        tools.set_agent("", "")
    mark = json.loads((_settings / "swarm.json").read_text())["Worker 4"]
    assert (mark["x"], mark["y"], mark["window"], mark["action"], mark["detail"]) == (150, 220, 77, "invoke", "pressing Save")
    assert screen.target() is None  # the point is used once


class _Rect:
    def width(self):
        return 100

    def height(self):
        return 40

    def xcenter(self):
        return 150

    def ycenter(self):
        return 220


class _Control:
    ControlTypeName = "ButtonControl"
    BoundingRectangle = _Rect()
    NativeWindowHandle = 77
    keeps = True

    def GetTopLevelControl(self):
        return self

    def __init__(self, name, patterns=True):
        self.Name, self.patterns, self.done = name, patterns, []

    def GetInvokePattern(self):
        return self if self.patterns else None

    def GetValuePattern(self):
        return self if self.patterns else None

    def Invoke(self, waitTime):
        assert waitTime == 0  # the package would otherwise sleep half a second after every action
        self.done.append("invoke")

    def SetValue(self, value, waitTime):
        self.Value = value if self.keeps else ""
        self.done.append(("set", value))


def test_controls_without_patterns_get_window_messages(monkeypatch):
    from ocade_companion import screen

    sent = []
    monkeypatch.setattr(screen, "_send", lambda control, message, text="": sent.append((message, text)) or True)
    bare = _Control("OK", patterns=False)
    assert screen._act(bare, "click", "") == "click Button 'OK'"
    assert screen._act(bare, "set", "hi") == "set Button 'OK' to 'hi'"
    assert sent == [(screen.BM_CLICK, ""), (screen.WM_SETTEXT, "hi")]
    full = _Control("OK")
    screen._act(full, "set", "x")
    assert full.done == [("set", "x")] and len(sent) == 2
    assert screen.target() == (150, 220)
    full.keeps = False
    with pytest.raises(RuntimeError, match="did not keep the text"):  # a value the app dropped is not a success
        screen._act(full, "set", "y")
    screen.target()


def test_ordinary_windows_buttons_are_pressed_without_the_app_coming_forward(monkeypatch):
    """Their own message, never UI Automation's Invoke or Toggle; a tick that did not change is not called done."""
    from ocade_companion import screen

    box = _Control("Ready")
    box.ClassName, box.NativeWindowHandle, box.ToggleState = "WindowsForms10.BUTTON.app.0", 7, 0
    box.GetTogglePattern = lambda: box
    monkeypatch.setattr(screen, "_send", lambda control, message, text="": setattr(box, "ToggleState", 1) or True)
    assert screen._press(box, "toggle", "", "CheckBox 'Ready'") == "toggle CheckBox 'Ready'" and box.done == []
    monkeypatch.setattr(screen, "_send", lambda *_: True)
    with pytest.raises(RuntimeError, match="did not change"):
        screen._press(box, "toggle", "", "CheckBox 'Ready'")


def test_every_swarm_role_has_its_own_colour():
    assert team.MAX_PARTS == 10
    assert len(set(team.COLOURS.values())) == len(team.COLOURS) == 13


def test_each_agent_reports_its_own_cursor(tmp_path, monkeypatch):
    import json

    from ocade_companion import client

    monkeypatch.setattr(client, "config_dir", lambda: tmp_path)
    monkeypatch.setitem(tools.ACTIONS, "list_files", lambda: "(empty)")
    for role in ("Worker 1", "Worker 2"):
        tools.set_agent(role, team.COLOURS[role])
        assert tools.run("list_files", {}) == (True, "(empty)")
    tools.set_agent("", "")
    marks = json.loads((tmp_path / "swarm.json").read_text())
    assert set(marks) >= {"Worker 1", "Worker 2"}
    assert marks["Worker 2"]["colour"] == "#ec4899"
    assert "x" not in marks["Worker 1"]  # off-screen work goes in the column beside the bubble


def test_every_worker_carries_the_shared_goal():
    text = team.brief({"goal": "fill column B"}, {"goal": "build the staff budget"})
    assert text.splitlines()[0] == "fill column B"
    assert "Team goal shared by every agent: build the staff budget" in text
