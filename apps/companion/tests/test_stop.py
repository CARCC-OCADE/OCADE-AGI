"""The panic stop: every agent, command, wait and planning call ends in under a second."""

from __future__ import annotations

import subprocess
import threading
import time

import pytest

from ocade_companion import agent, command, stop, tools
from ocade_companion.client import ApiError


@pytest.fixture(autouse=True)
def _reset(tmp_path):
    tools.use_workspace(str(tmp_path))
    yield
    stop.resume()
    tools._chosen.clear()


def _timed(work, act=stop.halt):
    """Seconds from the stop to the end of everything in `work`."""
    ended = []

    def body(fn):
        try:
            fn()
        except stop.Stopped:
            ended.append(True)

    threads = [threading.Thread(target=body, args=(fn,)) for fn in work]
    for t in threads:
        t.start()
    time.sleep(0.4)
    began = time.monotonic()
    act()
    for t in threads:
        t.join(5)
    took = time.monotonic() - began
    assert len(ended) == len(work)
    return took


def test_everything_halts_in_under_a_second(monkeypatch):
    monkeypatch.setattr(agent, "call", lambda *a, **k: time.sleep(30))  # a planning call that hangs
    took = _timed([lambda: command.run_command("sleep 30"), lambda: tools.wait(10), lambda: agent._plan("t", "x", [])] * 4)
    assert took < 1
    left = subprocess.run(["pgrep", "-fc", "^sleep 30$"], capture_output=True, text=True, check=False).stdout.strip()
    assert left == "0"  # the programs a command started are gone too


def test_stopping_one_task_leaves_the_others_running():
    seen = {}

    def run(name):
        stop.bind(name)
        try:
            stop.sleep(1.2)
            seen[name] = "finished"
        except stop.Stopped:
            seen[name] = "stopped"

    threads = [threading.Thread(target=run, args=(n,)) for n in ("a", "b")]
    for t in threads:
        t.start()
    time.sleep(0.2)
    stop.cancel("a")
    for t in threads:
        t.join()
    stop.forget("a")
    assert seen == {"a": "stopped", "b": "finished"}


def test_a_stopped_task_is_reported_as_stopped_not_done(monkeypatch):
    sent = []
    monkeypatch.setattr(agent, "call", lambda route, body, token="": sent.append((route, body)) or (time.sleep(30) if route == "step" else {}))
    result = {}
    thread = threading.Thread(target=lambda: result.update(r=agent.run_task("t", {"id": "p1", "goal": "g"}, log=lambda *_: None)))
    thread.start()
    time.sleep(0.4)
    stop.halt()
    thread.join(3)
    assert result["r"][0] == "cancelled" and not any(b.get("status") == "done" for _r, b in sent)


def test_lost_internet_is_waited_out_and_the_step_is_not_repeated(monkeypatch):
    """The connection drops twice during planning; the finished step runs once."""
    ran, tries = [], iter([None, ApiError(0, "network"), ApiError(0, "network"), None])
    replies = iter([{"content": {"role": "model", "parts": [{"functionCall": {"name": "write_file", "args": {"path": "a.txt", "content": "x"}}}]}},
                    {"content": {"role": "model", "parts": [{"functionCall": {"name": "finish", "args": {"summary": "ok"}}}]}}])

    def call(route, body, token=""):
        if route != "step":
            return {}
        if (error := next(tries)) is not None:
            raise error
        return next(replies)

    monkeypatch.setattr(agent, "call", call)
    monkeypatch.setattr(agent.stop, "sleep", lambda s: None)
    real = tools.run
    monkeypatch.setattr(tools, "run", lambda n, a: ran.append(n) or real(n, a))
    assert agent.work("t", "net", "write it", log=lambda *_: None) == ("done", "ok") and ran == ["write_file"]
