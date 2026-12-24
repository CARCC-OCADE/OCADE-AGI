"""Restarts, background reports, the instant channel, ghost preview and the screen check between steps."""

from __future__ import annotations

import json
import threading
import time

import pytest
from conftest import until

from ocade_companion import agent, approve, client, guard, journal, stop, tools, wake
from ocade_companion.report import Reporter


@pytest.fixture(autouse=True)
def _work(tmp_path, monkeypatch):
    tools.use_workspace(str(tmp_path))
    monkeypatch.setattr(agent, "call", lambda *a, **k: {})
    yield
    tools._chosen.clear()


def _fc(tool, /, **args):
    return {"functionCall": {"name": tool, "args": args}}


def test_a_restart_goes_on_without_repeating_finished_steps(monkeypatch):
    ran, seen = [], []
    real = tools.run

    def crash(name, args):
        ran.append(args.get("path"))
        if args.get("path") == "two.txt" and ran.count("two.txt") == 1:
            raise KeyboardInterrupt  # the computer goes off in the middle of step two
        return real(name, args)

    monkeypatch.setattr(tools, "run", crash)
    monkeypatch.setattr(agent, "_plan", lambda *a: {"role": "model", "parts": [_fc("write_file", path="one.txt", content="1"), _fc("write_file", path="two.txt", content="2")]})
    with pytest.raises(KeyboardInterrupt):
        agent.work("t", "job", "two files", log=lambda *_: None)

    replies = iter([[_fc("write_file", path="two.txt", content="2")], [_fc("finish", summary="both there")]])
    monkeypatch.setattr(agent, "_plan", lambda token, task, contents: seen.append(list(contents)) or {"role": "model", "parts": next(replies)})
    assert agent.work("t", "job", "two files", log=lambda *_: None) == ("done", "both there")
    assert ran == ["one.txt", "two.txt", "two.txt"]
    first, second, note = seen[0][-1]["parts"]
    assert first["functionResponse"]["response"]["ok"] and "cut off" in second["functionResponse"]["response"]["output"]
    note = note["text"]
    assert "write_file" in note and "two.txt" in note and "Check the real state first" in note
    assert journal.Journal("job").load() is None  # nothing is left to resume


def test_results_made_offline_are_sent_later(monkeypatch):
    def down(*_a, **_k):
        raise client.ApiError(0, "network")

    monkeypatch.setattr(agent, "call", down)
    agent._finish("t", {"id": "off1"}, "done", "made it")
    sent = []
    monkeypatch.setattr(client, "call", lambda route, body, token: sent.append(body) or {})
    assert journal.send_outcomes("t") == 1 and sent == [{"task_id": "off1", "status": "done", "result": "made it"}]
    assert journal.send_outcomes("t") == 0


def test_steps_do_not_wait_for_their_reports_and_order_is_kept():
    got = []

    def slow(route, body, token):
        threading.Event().wait(0.1)  # health: allow HX013 -- the slow network is what the test is about
        got.extend(e["step"] for e in body.get("entries") or [body["entry"]])
        return {}

    reporter = Reporter("t", "x", slow)
    began = time.monotonic()
    for i in range(50):
        reporter.add({"step": i, "note": "n", "output": ""})
    assert time.monotonic() - began < 0.05
    assert reporter.flush() and got == list(range(50))


def test_a_stop_pressed_on_the_website_is_seen_in_the_next_report():
    stop.bind("w1")
    reporter = Reporter("t", "w1", lambda *a: {"status": "cancelled"})
    reporter.add({"step": 1, "note": "", "output": ""})
    reporter.flush()
    with pytest.raises(stop.Stopped):
        stop.check()
    stop.forget("w1")
    stop.bind("")


class _Socket:
    """Stands in for ocade.in's Realtime channel."""

    def __init__(self):
        self.sent, self.inbox, self.closed = [], [], False

    def settimeout(self, _s): ...

    def send(self, text):
        self.sent.append(json.loads(text))

    def recv(self):
        import websocket

        if self.closed:
            return ""
        if self.inbox:
            return json.dumps(self.inbox.pop(0))
        threading.Event().wait(0.01)  # health: allow HX013 -- a socket with nothing to say yet
        raise websocket.WebSocketTimeoutException

    def close(self):
        self.closed = True


def test_the_instant_channel_wakes_the_companion_and_carries_a_stop():
    socket, woken = _Socket(), threading.Event()
    socket.inbox.append({"event": "phx_reply", "ref": "1", "payload": {"status": "ok"}})
    channel = wake.Wake(woken.set, connect=lambda info: socket)
    channel.use({"url": "ws://x", "key": "k", "topic": "ocade-1"})
    assert woken.wait(1) and channel.up.is_set()
    assert socket.sent[0]["topic"] == "realtime:ocade-1" and socket.sent[0]["event"] == "phx_join"
    woken.clear()
    began = time.monotonic()
    socket.inbox.append({"event": "broadcast", "topic": "realtime:ocade-1", "payload": {"payload": {"task": "a", "status": "queued"}}})
    assert woken.wait(1) and time.monotonic() - began < 0.1
    socket.inbox.append({"event": "broadcast", "topic": "realtime:ocade-1", "payload": {"payload": {"task": "gone", "status": "cancelled"}}})
    stop.bind("gone")
    until(stop.stopped)
    stop.forget("gone")
    stop.bind("")
    channel.close()


def test_the_ghost_preview_runs_only_what_stays_ticked(monkeypatch):
    ran, shown = [], []
    monkeypatch.setattr(tools, "facts", lambda n, a: {"label": a.get("name", ""), "window": "Mail"})
    monkeypatch.setattr(tools, "run", lambda n, a: ran.append(a) or (True, "ok"))
    monkeypatch.setattr(tools, "busy", lambda *a: False)
    monkeypatch.setattr(approve, "put", lambda token, task, form: shown.append(form) or {"decision": "allow", "s0": True, "s1": True, "s2": False})
    worker = agent.Agent("t", "pre", "tidy", log=lambda *_: None)
    worker.shared.session = guard.Session(permission="full")
    worker.turn([_fc("write_file", path="a.txt", content="hi")["functionCall"], _fc("invoke", name="Send")["functionCall"], _fc("invoke", name="Delete all")["functionCall"]])
    assert [f["label"] for f in shown[0]["fields"]] == ["Write the file a.txt", "Press “Send”", "Press “Delete all”"]
    assert len(shown) == 1  # approved once in the preview, not asked again
    assert ran == [{"path": "a.txt", "content": "hi"}, {"name": "Send"}]
    last = worker.contents[-1]["parts"][2]["functionResponse"]["response"]
    assert not last["ok"] and "unticked" in last["output"]


def test_ask_first_mode_shows_every_change(monkeypatch):
    asked = []
    monkeypatch.setattr(approve, "put", lambda token, task, form: asked.append(form["kind"]) or {})
    worker = agent.Agent("t", "ask", "x", log=lambda *_: None)
    worker.shared.session = guard.Session(permission="ask")
    worker.turn([_fc("write_file", path="a.txt", content="hi")["functionCall"]])
    assert asked == ["preview"] and not (tools.workspace() / "a.txt").exists()
    worker.turn([_fc("list_files")["functionCall"]])
    assert asked == ["preview"]  # looking needs no question


def test_the_rest_of_a_reply_waits_when_another_window_comes_up(monkeypatch):
    titles = iter(["Report - Word", "Report* - Word", "Report* - Word", "Inbox - Outlook"])
    monkeypatch.setattr(tools.screen, "where", lambda: (next(titles, "Inbox - Outlook"), ""))
    monkeypatch.setattr(tools, "facts", lambda n, a: {"label": a["name"], "window": "Report - Word"})
    monkeypatch.setattr(tools, "busy", lambda *a: False)
    ran = []
    monkeypatch.setattr(tools, "run", lambda n, a: ran.append(a["name"]) or (True, "ok"))
    worker = agent.Agent("t", "moved", "x", log=lambda *_: None)
    worker.shared.session = guard.Session(permission="full")
    worker.turn([_fc("invoke", name=n)["functionCall"] for n in ("Bold", "Italic", "Underline", "Close")])
    assert ran == ["Bold", "Italic"]  # a changed title in the same app is fine; another app is not
    replies = [p["functionResponse"]["response"] for p in worker.contents[-1]["parts"]]
    assert "screen changed" in replies[2]["output"] and "screen changed" in replies[3]["output"]


def test_a_window_the_person_is_using_is_left_for_later(monkeypatch):
    from ocade_companion import presence

    monkeypatch.setattr(presence, "idle_seconds", lambda: 0.1)
    monkeypatch.setattr(presence, "PATIENCE", 0.2)
    assert not presence.wait_free("Report - Word", lambda: "Report - Word", 0.2)
    assert presence.wait_free("Book1 - Excel", lambda: "Report - Word", 0.2)
    monkeypatch.setattr(presence, "idle_seconds", lambda: 60)
    assert presence.wait_free("Report - Word", lambda: "Report - Word", 0.2)


def test_the_call_limit_the_person_set_ends_the_task(monkeypatch):
    def refuse(*_a, **_k):
        raise client.ApiError(409, "task_budget")

    monkeypatch.setattr(agent, "call", refuse)
    status, result = agent.work("t", "lim", "x", log=lambda *_: None)
    assert status == "failed" and "limit of model calls you set" in result


def test_handing_over_waits_for_the_person_and_reads_nothing(monkeypatch):
    forms = []
    monkeypatch.setattr(approve, "put", lambda token, task, form: forms.append(form) or {"decision": "allow"})
    worker = agent.Agent("t", "ho", "x", log=lambda *_: None)
    reply, halted = worker.call(0, "hand_over", {"what": "Type your password", "window": "Bank"})
    assert reply["ok"] and halted == "" and forms[0]["kind"] == "hand_over" and forms[0]["fields"] == []
