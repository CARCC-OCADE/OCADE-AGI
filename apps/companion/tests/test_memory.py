"""Muscle memory: a finished goal repeats from its saved steps without asking the model."""

from __future__ import annotations

from ocade_companion import agent, memory


def _planner(steps):
    """A fake planner that sends these tool calls one reply at a time, then finish."""
    replies = [{"parts": [{"functionCall": {"name": n, "args": a}}]} for n, a in steps]
    replies.append({"parts": [{"functionCall": {"name": "finish", "args": {"summary": "report written"}}}]})
    calls = []

    def plan(token, task_id, contents):
        calls.append(contents)
        return replies[len(calls) - 1]

    return plan, calls


def test_a_finished_goal_replays_without_the_model(monkeypatch):
    plan, calls = _planner([("list_files", {}), ("write_file", {"path": "r.txt", "content": "hi"})])
    ran = []
    monkeypatch.setattr(agent, "_plan", plan)
    monkeypatch.setattr(agent, "call", lambda *a, **k: {})
    run = lambda name, args: (ran.append(name) or True, "ok")
    monkeypatch.setattr(agent.tools, "run", run)
    assert agent.work("t", "1", "Write the report!", log=lambda *_: None) == ("done", "report written")
    assert len(calls) == 3
    ran.clear()
    status, result = agent.work("t", "2", "write the   report", log=lambda *_: None)
    assert status == "done" and result.startswith("report written (repeated from memory")
    assert len(calls) == 3  # no planning call the second time
    assert ran == ["write_file"]  # looking steps are not replayed


def test_routines_that_clicked_the_screen_are_not_saved():
    assert not memory.learn("open budget", [("launch_app", {"name": "Excel"}), ("click", {"index": 3})], "done")
    assert memory.recall("open budget") is None


def test_a_failed_replay_is_forgotten_and_the_planner_continues(monkeypatch):
    memory.learn("tidy notes", [("write_file", {"path": "a", "content": "1"}), ("invoke", {"name": "Save"})], "tidied")
    plan, calls = _planner([])
    monkeypatch.setattr(agent, "_plan", plan)
    monkeypatch.setattr(agent, "call", lambda *a, **k: {})
    monkeypatch.setattr(agent.tools, "run", lambda name, args: (name != "invoke", "no Save button" if name == "invoke" else "ok"))
    assert agent.work("t", "3", "tidy notes", log=lambda *_: None) == ("done", "report written")
    first = calls[0][0]["parts"][0]["text"]
    assert "replayed 1 remembered steps" in first and "no Save button" in first
    assert memory.recall("tidy notes") is not None  # relearned from the planner's successful run
    assert memory.recall("tidy notes")["steps"] == [["write_file", {"path": "a", "content": "1"}]]
