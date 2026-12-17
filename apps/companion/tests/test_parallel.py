"""Several tasks at once, and the agent's own running plan."""

import threading

from ocade_companion import agent
from ocade_companion.tray import Slots


def test_slots_hand_out_distinct_numbers_and_block_when_full():
    slots = Slots(2)
    a, b = slots.take(), slots.take()
    assert {a, b} == {0, 1} and slots.take() is None and slots.busy() == 2
    freed = threading.Event()
    waiter = threading.Thread(target=lambda: (slots.wait(), freed.set()))
    waiter.start()
    assert not freed.wait(0.1)
    slots.give(a)
    assert freed.wait(1) and slots.take() == a


def test_plan_is_reported_not_run(monkeypatch):
    replies = iter([
        {"role": "model", "parts": [{"functionCall": {"name": "plan", "args": {"steps": ["model body", "add wheels", "render"]}}}]},
        {"role": "model", "parts": [{"functionCall": {"name": "finish", "args": {"summary": "car done"}}}]},
    ])
    reported, ran = [], []
    monkeypatch.setattr(agent, "_plan", lambda *_: next(replies))
    monkeypatch.setattr(agent, "call", lambda route, body, token: reported.append(body))
    monkeypatch.setattr(agent, "_replay", lambda *a: (None, ""))
    monkeypatch.setattr(agent.memory, "learn", lambda *a: None)
    status, result = \
        agent.work("t", "task", "build a car", run=lambda n, a: (ran.append(n), (True, ""))[1], log=lambda *_: None)
    assert (status, result) == ("done", "car done")
    assert ran == [] and reported[0]["entry"]["action"] == "plan" and "add wheels" in reported[0]["entry"]["output"]


def test_ask_person_waits_for_answers(monkeypatch):
    replies = iter([{"answers": None, "status": "running"}, {"answers": {"name": "Asha"}, "status": "running"}])
    sent = []

    def fake(route, body, token):
        sent.append(route)
        return next(replies) if route == "answers" else {}

    monkeypatch.setattr(agent, "call", fake)
    out = agent.ask_person("t", "task", {"title": "Visa form", "fields": [{"name": "name", "label": "Name", "type": "text"}]},
                           log=lambda *_: None, wait=lambda s: None)
    assert out == {"ok": True, "answers": {"name": "Asha"}} and sent[:2] == ["ask", "report"]


def test_long_tasks_send_the_goal_and_the_newest_turns_only():
    from ocade_companion.agent import recent

    contents = [{"role": "user", "parts": [{"text": "Goal: g"}]}]
    for i in range(100):
        contents.append({"role": "model", "parts": [{"functionCall": {"name": "click", "args": {"i": i}}}]})
        contents.append({"role": "user", "parts": [{"functionResponse": {"name": "click", "response": {"i": i}}}]})
    sent = recent(contents)
    assert len(sent) <= 61 and sent[0]["parts"][0]["text"] == "Goal: g"
    assert sent[1]["role"] == "model" and sent[-1]["parts"][0]["functionResponse"]["response"] == {"i": 99}
    assert "earlier steps are done" in sent[0]["parts"][-1]["text"]
    assert recent(contents[:11]) == contents[:11]  # short tasks are sent whole
