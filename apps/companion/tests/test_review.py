"""Races, restarts and lost connections: a stop stays a stop, an answer reaches its own question, nothing runs twice."""

from __future__ import annotations

import json
import socket
import threading
from pathlib import Path

import pytest
from conftest import until

from ocade_companion import agent, approve, client, guard, index, journal, local, skills, stop, team, tools, tray, undo


@pytest.fixture(autouse=True)
def _work(tmp_path, monkeypatch):
    tools.use_workspace(str(tmp_path / "ws"))
    monkeypatch.setattr(agent, "call", lambda *a, **k: {})
    yield
    tools._chosen.clear()


def _down(*_a, **_k):
    raise client.ApiError(0, "network")


def test_two_agents_never_get_each_others_answer(monkeypatch):
    """The server holds one question per task. The person allows Excel and refuses the deletion."""
    form, seen = {}, threading.Event()

    def server(route, body, token=""):
        if route == "ask":
            form.clear()
            form.update(body["form"])
            seen.set()
            return {}
        return {"answers": {"decision": "allow" if "excel" in form["title"] else "deny"}, "status": "running"}

    monkeypatch.setattr(approve, "call", server)
    real, got = approve.put, {}
    monkeypatch.setattr(approve, "put", lambda t, i, f: real(t, i, f))
    need = {"delete": guard.Need("delete", "OCADE wants to delete something"), "app": guard.Need("app", "Allow OCADE to use excel?", "excel")}
    threads = [threading.Thread(target=lambda k=k: got.update({k: approve.decide("t", "swarm", need[k], "")})) for k in need for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(10)
    assert got == {"delete": "deny", "app": "allow"}


def test_a_question_survives_a_short_break_in_the_internet(monkeypatch):
    replies = iter([_down, lambda *a: {"answers": {"decision": "allow"}}])
    monkeypatch.setattr(approve, "call", lambda route, *a: {} if route == "ask" else next(replies)())
    assert approve.put("t", "blip", {}, wait=lambda s: None) == {"decision": "allow"}


def test_a_long_skill_is_shown_whole_with_the_real_labels(monkeypatch):
    shown = []

    def answer(token, task, form):
        shown.append([f["label"] for f in form["fields"]])
        return {"decision": "allow", "s70": False}

    monkeypatch.setattr(approve, "put", answer)
    kept = approve.preview("t", "long", [("click", {"index": i}, f"Pay {i}") for i in range(90)])
    assert [label for part in shown for label in part] == [f"Click “Pay {i}”" for i in range(90)]
    assert max(map(len, shown)) <= 60 and 70 not in kept and len(kept) == 89  # the server keeps 60 fields


def test_a_long_command_says_that_it_was_cut_and_shows_its_end():
    said = approve.words("run_command", {"command": "echo " + "a" * 3000 + "; rm -rf ~/Documents"})
    assert "not shown" in said and said.endswith("rm -rf ~/Documents") and len(said) < 1000


def test_resume_right_after_stop_does_not_revive_a_task():
    stop.bind("busy")
    stop.halt()
    stop.resume()
    with pytest.raises(stop.Stopped):
        stop.check()
    stop.forget("busy")
    stop.check()
    stop.bind("")


def test_yes_after_stop_runs_nothing(monkeypatch):
    ran = []
    monkeypatch.setattr(tools, "facts", lambda n, a: {"label": "Send", "window": "Mail"})
    monkeypatch.setattr(tools, "busy", lambda *a: False)
    monkeypatch.setattr(tools, "run", lambda n, a: ran.append(n) or (True, "ok"))
    monkeypatch.setattr(approve, "decide", lambda *a: stop.cancel("late") or "allow")
    worker = agent.Agent("t", "late", "x", log=lambda *_: None)
    worker.shared.session = guard.Session(permission="full")
    stop.bind("late")
    with pytest.raises(stop.Stopped):
        worker.act("invoke", {"name": "Send"})
    stop.forget("late")
    stop.bind("")
    assert ran == []


def test_a_task_stopped_offline_is_closed_when_the_internet_is_back(monkeypatch):
    def halted(*_a, **_k):
        raise stop.Stopped

    monkeypatch.setattr(agent, "work", halted)
    assert agent.run_task("t", {"id": "off", "goal": "x"}, log=lambda *_: None)[0] == "cancelled"
    sent = []
    monkeypatch.setattr(client, "call", lambda route, body, token: sent.append(body) or {})
    journal.send_outcomes("t")
    assert [(b["task_id"], b["status"]) for b in sent] == [("off", "failed")]


def test_an_error_nobody_expected_still_ends_the_task(monkeypatch):
    monkeypatch.setattr(agent, "work", lambda *a, **k: 1 / 0)
    status, result = agent.run_task("t", {"id": "odd", "goal": "x"}, log=lambda *_: None)
    assert status == "failed" and "ended early" in result


def test_the_tray_does_not_start_a_task_twice_after_a_break_in_the_internet(monkeypatch):
    app, go, begun = tray.Tray(), threading.Event(), []
    monkeypatch.setattr(app, "set_status", lambda text: None)
    monkeypatch.setattr(tray, "run_task", lambda token, task, rules=None: (begun.append(task["id"]), go.wait(5), ("done", ""))[2])
    monkeypatch.setattr(tray, "call", lambda route, body, token: {"tasks": [{"id": "one", "goal": "x"}]})
    app.carry_on()
    until(lambda: begun)
    app.carry_on()
    assert app.slots.busy() == 1
    go.set()
    until(lambda: not app.slots.busy())
    assert begun == ["one"] and not app.active


def test_a_failing_automation_does_not_take_the_stop_button_along(monkeypatch):
    app, looks = tray.Tray(), []

    class Watcher:
        def tick(self):
            looks.append(1)
            raise RuntimeError("the device list is broken")

    app.watcher = Watcher()
    monkeypatch.setattr(app, "set_status", lambda text: None)
    monkeypatch.setattr(app, "obey_window", lambda: None)
    monkeypatch.setattr(app.stop, "wait", lambda seconds: len(looks) >= 2)
    app.housekeeping()
    assert len(looks) == 2


def test_a_restart_inside_a_saved_skill_does_not_play_it_again(monkeypatch):
    skill = skills.put(skills.new("Weekly", [{"name": "write_file", "args": {"path": f"{n}.txt", "content": n}} for n in "ab"]))
    ran, given, real = [], [], tools.run

    def crash(name, args):
        ran.append(args["path"])
        if args["path"] == "b.txt":
            raise KeyboardInterrupt
        return real(name, args)

    monkeypatch.setattr(tools, "run", crash)
    task = {"id": "sk", "goal": json.dumps({"id": skill["id"]}), "scope": ["do:skill"]}
    with pytest.raises(KeyboardInterrupt):
        local.run_skill("t", task, {"id": skill["id"]})
    monkeypatch.setattr(agent, "_plan", lambda token, tid, contents: given.append(contents) or {"parts": [{"functionCall": {"name": "finish", "args": {"summary": "ok"}}}]})
    assert local.run_skill("t", task, {"id": skill["id"]})[0] == "done"
    assert ran == ["a.txt", "b.txt"] and "cut off" in str(given[0]) and "1 of its steps are done" in str(given[0])


def test_a_terminal_command_is_not_repeated_after_a_restart():
    task = {"id": "sh", "goal": "echo hi >> log.txt", "scope": ["terminal:default"]}
    assert agent._direct("t", task)[0] == "done"
    status, why = agent._direct("t", task)  # the same task again: the first answer never left this computer
    assert status == "failed" and "not run a second time" in why
    assert (tools.workspace() / "log.txt").read_bytes().count(b"h") == 1  # PowerShell writes it as UTF-16


def test_a_team_goes_on_with_its_unfinished_parts(monkeypatch):
    parts = [{"goal": "one", "screen": False}, {"goal": "two", "screen": False}]
    monkeypatch.setattr(team, "call", lambda *a, **k: {"parts": parts})
    ran, crash = [], [True]

    def work(token, task_id, goal, run=None, log=print, role=""):
        ran.append((role, goal.split("\n")[0]))
        if goal.startswith("two") and crash:
            crash.clear()
            until(lambda: journal.noted("team").get("outcomes", [None])[0])
            raise KeyboardInterrupt
        return "done", "ok"

    monkeypatch.setattr(team, "work", work)
    with pytest.raises(KeyboardInterrupt):
        team.run_team("t", {"id": "team", "goal": "both"}, lambda *_: None)
    ran.clear()
    assert team.run_team("t", {"id": "team", "goal": "both"}, lambda *_: None)[0] == "done"
    assert [r for r in ran if r[0] != "Monitor"] == [("Worker 2", "two")]


def _change(task, step, path, text, role=""):
    with undo.Change(task, step, "write_file", {"path": path}, role=role):
        tools.write_file(path, text)


def test_undoing_one_agents_step_leaves_the_other_agents_file():
    _change("u", 1, "a.txt", "a", "Worker 1")
    _change("u", 1, "b.txt", "b", "Worker 2")
    first = next(e for e in undo.timeline() if e["agent"] == "Worker 1")
    undo.undo("u", first["step"])
    assert not (tools.workspace() / "a.txt").exists() and (tools.workspace() / "b.txt").exists()


def test_a_half_written_line_does_not_lose_the_other_backups():
    (tools.workspace() / "a.txt").write_text("mine")
    _change("cut", 1, "a.txt", "ocade")
    with undo._log("cut").open("a") as log:
        log.write('{"step": 2, "fil')
    undo.undo("cut")
    assert (tools.workspace() / "a.txt").read_text() == "mine"


def test_a_file_locked_by_its_app_does_not_end_the_task(monkeypatch):
    (tools.workspace() / "~$book.xlsx").write_text("lock")
    real = undo._digest

    def locked(path):
        if path.name.startswith("~$"):
            raise PermissionError(13, "in use")
        return real(path)

    monkeypatch.setattr(undo, "_digest", locked)
    with undo.Change("lock", 1, "run_command", {}):
        (tools.workspace() / "new.txt").write_text("x")
    assert [f["path"] for e in undo.entries("lock") for f in e["files"]] == ["new.txt"]


def test_one_private_folder_does_not_hide_the_rest(tmp_path, monkeypatch):
    docs = tmp_path / "docs"
    (docs / "My Music").mkdir(parents=True)
    (docs / "zebra.txt").write_text("stripes")
    real = Path.iterdir

    def iterdir(self):
        if self.name == "My Music":
            raise PermissionError(5, "Access is denied")
        return real(self)

    monkeypatch.setattr(Path, "iterdir", iterdir)
    index.set_folders([str(docs)])
    assert "zebra.txt" in index.answer("stripes")


def test_a_connection_cut_half_way_counts_as_no_internet(monkeypatch):
    with socket.create_server(("127.0.0.1", 0)) as server:
        def cut():
            conn, _ = server.accept()
            conn.recv(100)
            conn.close()

        threading.Thread(target=cut, daemon=True).start()
        monkeypatch.setattr(client, "API", f"http://127.0.0.1:{server.getsockname()[1]}")
        with pytest.raises(client.ApiError) as error:
            client.call("poll", {})
    assert error.value.code == "network"


@pytest.mark.parametrize("answer,joined", [("False", False), (None, False), ("True", True)])
def test_a_connect_link_from_elsewhere_needs_a_yes_on_this_computer(monkeypatch, tmp_path, answer, joined):
    def server(route, body, token=""):
        if not body.get("confirm"):
            raise client.ApiError(409, "confirm")
        return {"token": "ocd_x"}

    monkeypatch.setattr(client, "call", server)
    monkeypatch.setattr(tray, "ask", lambda *a: answer)
    device = client.Device(tmp_path / "device.json")
    if joined:
        device.redeem("c")
    else:
        with pytest.raises(client.ApiError):
            device.redeem("c")
    assert bool(device.token) is joined


def test_a_click_is_judged_by_what_is_on_screen_now(monkeypatch):
    from contextlib import nullcontext

    from ocade_companion import screen, uia

    monkeypatch.setattr(screen, "available", lambda: True)
    monkeypatch.setattr(screen, "where", lambda: ("Shop", ""))
    monkeypatch.setattr(screen, "_uia", nullcontext)
    monkeypatch.setattr(screen, "_last", [screen.Item(0, "Button", "Next", 5, 5)])
    monkeypatch.setattr(uia, "at", lambda x, y: uia.Node("Button", "Pay now", (0, 0, 10, 10)))
    seen = agent._facts(screen.facts("", index=0))
    assert guard.sensitive("click", {"index": 0}, seen) == "pay"


def test_ok_on_a_page_question_is_judged_by_that_question(monkeypatch):
    from ocade_companion import browser

    class Tab:
        asked = ("#go", "Delete everything?")

        def run(self, script):
            return "https://x.example" if script == "location.href" else {"label": "Go", "secret": False, "posts": True}

    monkeypatch.setitem(browser._state, "tabs", {"OCADE": Tab()})
    seen = agent._facts(browser.facts("click", "#go"))
    assert guard.sensitive("browser", {"action": "click", "target": "#go", "confirm": True}, seen) == "delete"
    assert guard.sensitive("browser", {"action": "click", "target": "#other"}, agent._facts(browser.facts("click", "#other"))) == ""


def test_stop_ends_a_render_at_once(monkeypatch):
    import sys

    from ocade_companion import render

    monkeypatch.setattr(render, "_program", lambda app: sys.executable)
    (tools.workspace() / "slow.py").write_text("")
    monkeypatch.setattr(render, "_run", lambda command, real=render._run: real([sys.executable, "-c", "import threading; threading.Event().wait(30)"]))
    stop.bind("render")
    threading.Timer(0.3, stop.cancel, ["render"]).start()
    with pytest.raises(stop.Stopped):
        render.render("blender", "slow.py")
    stop.forget("render")
    stop.bind("")
