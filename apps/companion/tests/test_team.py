"""Swarm mode: the Supervisor's parts run, a failed part goes to the advisor, and the monitor has the last word."""

from __future__ import annotations

import threading

from ocade_companion import team, tools


def test_parts_run_then_advisor_and_monitor(monkeypatch):
    calls, reports = [], []

    def fake_call(route, body, token=""):
        if route == "plan":
            return {"parts": [{"goal": "write notes", "screen": False}, {"goal": "open the sheet"}]}
        reports.append(body)
        return {}

    def fake_work(token, task_id, goal, run=None, log=print, role=""):
        calls.append((role, goal.splitlines()[0], tools.INPUT._is_owned()))
        return ("failed", "no excel") if goal == "open the sheet" else ("done", f"{role} ok")

    monkeypatch.setattr(team, "call", fake_call)
    monkeypatch.setattr(team, "work", fake_work)
    status, result = team.run_team("tok", {"id": "t1", "goal": "big goal"})
    assert (status, result) == ("done", "Monitor ok")
    roles = {c[0]: c for c in calls}
    assert roles["Worker 1"][2] is False  # a file-only part does not hold the mouse and keyboard
    assert roles["Worker 2"][2] is True
    assert roles["Advisor"][1].startswith("Worker 2 could not finish")
    assert calls[-1][0] == "Monitor"
    assert reports[0]["entry"]["note"] == "Supervisor · Split into 2 parts"
    assert reports[1]["entry"]["note"] == "Advisor · No conflicts"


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
    monkeypatch.setattr(agent.tools, "run", lambda name, args: (True, "saved"))
    status, _ = agent.work("t", "id", "goal", run=None, log=lambda *_: None)
    texts = [[p.get("text", "") for p in c["parts"]] for c in sent[1:]]
    assert status == "done"
    assert not any("identical" in t for t in texts[0])
    assert any("identical" in t for t in texts[1])


def test_parts_that_share_a_resource_never_overlap(monkeypatch):
    """Ten workers run at once, but the two that both edit budget.xlsx take turns on it."""
    import time

    active, peak, overlap = set(), [0], []
    guard = threading.Lock()
    parts = [{"goal": f"part {i}", "screen": False, "uses": ["Budget.xlsx"] if i < 2 else [f"file{i}"]} for i in range(10)]

    def fake_call(route, body, token=""):
        return {"parts": parts} if route == "plan" else {}

    def fake_work(token, task_id, goal, run=None, log=print, role=""):
        with guard:
            if goal in ("part 0", "part 1") and ({"part 0", "part 1"} & active):
                overlap.append(goal)
            active.add(goal)
            peak[0] = max(peak[0], len(active))
        time.sleep(0.05)
        with guard:
            active.discard(goal)
        return "done", role

    monkeypatch.setattr(team, "call", fake_call)
    monkeypatch.setattr(team, "work", fake_work)
    assert team.run_team("tok", {"id": "t", "goal": "g"})[0] == "done"
    assert overlap == []
    assert peak[0] >= 8  # the other workers ran in parallel


def test_advisor_review_names_shared_resources():
    parts = [{"goal": "a", "uses": ["Report.docx"]}, {"goal": "b", "uses": ["report.docx "]}, {"goal": "c", "screen": False}]
    assert team.shared(parts) == {"report.docx": [1, 2]}
    assert team._review(parts) == ["report.docx: parts 1, 2 take turns", "mouse and keyboard: parts 1, 2 take turns"]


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
