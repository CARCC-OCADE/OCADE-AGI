"""Team mode: the leader's parts run, a failed part goes to the advisor, and the monitor has the last word."""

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
    assert reports[0]["entry"]["note"] == "Leader · Split into 2 parts"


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
