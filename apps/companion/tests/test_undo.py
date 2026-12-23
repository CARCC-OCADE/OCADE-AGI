"""Backups before every change; undo per task and per step; newer work is never destroyed."""

from __future__ import annotations

import pytest

from ocade_companion import command, race, tools, undo, verify


@pytest.fixture
def work(tmp_path):
    tools.use_workspace(str(tmp_path))
    yield tmp_path
    tools._chosen.clear()


def _do(step, name, args, kind=""):
    with undo.Change("t1", step, name, args, kind):
        ok, out = tools.run(name, args)
    assert ok, out


def test_undo_puts_every_file_back(work):
    (work / "old.txt").write_text("first")
    (work / "keep.txt").write_text("keep")
    _do(1, "write_file", {"path": "old.txt", "content": "second"})
    _do(2, "write_file", {"path": "new/made.txt", "content": "made"})
    _do(3, "create_spreadsheet", {"path": "sheet", "sheets": [{"name": "A", "rows": [["x"], ["1"]]}]})
    _do(4, "run_command", {"command": "rm keep.txt && mv old.txt moved.txt && echo hi > note.txt"})
    out = undo.undo("t1")
    assert (work / "old.txt").read_text() == "first" and (work / "keep.txt").read_text() == "keep"
    assert sorted(p.relative_to(work).as_posix() for p in work.rglob("*") if p.is_file()) == ["keep.txt", "old.txt"]
    assert "Put back" in out and undo.summary("t1")["undo"] == 0


def test_one_step_can_be_undone_alone(work):
    _do(1, "write_file", {"path": "a.txt", "content": "a"})
    _do(2, "write_file", {"path": "b.txt", "content": "b"})
    undo.undo("t1", 2)
    assert (work / "a.txt").exists() and not (work / "b.txt").exists()
    assert [e["step"] for e in undo.timeline() if not e.get("undone")] == [1]


def test_a_file_the_person_changed_since_is_left_alone(work):
    (work / "a.txt").write_text("mine")
    _do(1, "write_file", {"path": "a.txt", "content": "ocade"})
    (work / "a.txt").write_text("my newer text")
    out = undo.undo("t1")
    assert (work / "a.txt").read_text() == "my newer text" and "Left alone" in out and "a.txt" in out


def test_what_cannot_be_undone_is_said(work):
    with undo.Change("t1", 1, "invoke", {"name": "Send"}, "send") as change:
        change.after = "click Button 'Send', OTP 482913"
    assert undo.summary("t1") == {"undo": 0, "cannot_undo": ["A message or upload that was sent cannot be taken back."]}
    assert "cannot be taken back" in undo.undo("t1")
    assert "482913" not in str(undo.timeline())


def test_old_backups_are_tidied(work):
    import time

    _do(1, "write_file", {"path": "a.txt", "content": "a"})
    undo.tidy(time.time() + 40 * 86400)
    assert undo.timeline() == [] and not list((undo._store()).iterdir())


def _s(tool, ok=True, kind="", **args):
    return {"name": tool, "args": args, "ok": ok, "kind": kind}


def test_done_is_refused_until_the_result_is_real(work):
    assert verify.problems([_s("write_file", path="gone.txt")]) == ["gone.txt does not exist"]
    (work / "bad.xlsx").write_text("not a workbook")
    assert "valid Office file" in verify.problems([_s("create_spreadsheet", path="bad")])[0]
    (work / "ok.txt").write_text("x")
    assert verify.problems([_s("write_file", path="ok.txt"), _s("write_file", path="failed.txt", ok=False)]) == []
    sent = _s("invoke", kind="send", name="Send")
    assert "nobody looked" in verify.problems([sent])[0] and verify.problems([sent, _s("read_screen")]) == []


def test_race_keeps_the_first_verified_result_and_learns(work):
    from ocade_companion import stop

    (work / "in.txt").write_text("in")

    def attempt(method, goal, name):
        if method == "apps":
            (tools.workspace() / "slow.txt").write_text("loser")
            stop.sleep(5)
        assert (tools.workspace() / "in.txt").read_text() == "in"
        command.run_command("echo done > out.txt")
        return "done", "made out.txt"

    status, result = race.run("r1", "make a report", attempt)
    assert status == "done" and "files way finished first" in result
    assert sorted(p.name for p in work.iterdir()) == ["in.txt", "out.txt"]  # the loser's copy left nothing behind
    assert race.order("another report")[0] == "files"
    undo.undo("r1")
    assert not (work / "out.txt").exists()  # the winner's result can be undone like any other step


def test_race_says_when_both_ways_failed(work):
    status, result = race.run("r2", "x", lambda m, g, n: ("failed", f"no {m}"))
    assert status == "failed" and "no files" in result and "no apps" in result


@pytest.mark.parametrize(("steps", "fine"), [
    ([_s("write_file", path="ok.txt")], True),  # OCADE checks the file itself
    ([_s("invoke", name="Save")], False),
    ([_s("run_command", command="rm x", kind="delete")], False),
    ([_s("browser", action="click", target="Pay", kind="pay"), _s("browser", action="read")], False),
    ([_s("browser", action="click", target="Save"), _s("browser", action="open", url="/list"), _s("browser", action="read")], False),
    ([_s("browser", action="click", target="Save"), _s("browser", action="read")], True),
])
def test_finish_with_unseen_steps(steps, fine):
    assert (verify.unseen(steps, "Asha Rao Meera", "Asha Rao", ["Meera"]) == "") is fine
