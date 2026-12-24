"""Automations, the private search index, teaching and the Companion's own updates."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import platform
import subprocess
import sys
import time
from pathlib import Path

import pytest

from ocade_companion import automations, client, index, local, skills, teach, updater


# ---------- when this, do that ----------
def _watch(clock, **kw):
    fired = []
    return fired, automations.Watcher(lambda item, values: fired.append((item["name"], values)), now=lambda: clock[0], **kw)


def test_automations_start_switched_off_and_run_on_time(tmp_path):
    clock = [time.mktime((2026, 12, 21, 8, 59, 0, 0, 0, -1))]  # a Monday
    item = automations.add("s1", "Morning", {"kind": "time", "at": "09:00", "days": ["mon"]})
    fired, watcher = _watch(clock)
    clock[0] += 60
    watcher.tick()
    assert fired == [] and not item["on"]
    automations.switch(item["id"], True)
    watcher.tick()
    clock[0] += 20
    watcher.tick()
    assert fired == [("Morning", {})]  # once, not every second of that minute
    clock[0] += 86400
    watcher.tick()
    assert len(fired) == 1  # Tuesday is not ticked


def test_a_new_file_fires_once_it_stopped_growing(tmp_path):
    (tmp_path / "already.pdf").write_text("x")
    item = automations.add("s1", "Invoice", {"kind": "file", "folder": str(tmp_path), "pattern": "*.pdf"})
    automations.switch(item["id"], True)
    clock = [1000.0]
    fired, watcher = _watch(clock)
    watcher.tick()
    new = tmp_path / "new.pdf"
    new.write_text("a")
    (tmp_path / "other.txt").write_text("a")
    for size in (1, 2):
        clock[0] += 1
        new.write_text("a" * size * 10)
        watcher.tick()
    assert fired == []
    for _ in range(4):
        clock[0] += 1.5
        watcher.tick()
    assert fired == [("Invoice", {"file": str(new)})]


def test_email_and_device_triggers(monkeypatch):
    monkeypatch.setattr(automations.platform, "system", lambda: "Windows")
    mail = automations.add("s1", "Bill", {"kind": "email", "from": "bank", "subject": "statement"})
    stick = automations.add("s2", "Stick", {"kind": "device", "name": "kingston"})
    for item in (mail, stick):
        automations.switch(item["id"], True)
    attached, clock = {"Keyboard"}, [1000.0]
    messages = [{"id": "1", "from": "Bank <a@bank.example>", "subject": "Your statement"}, {"id": "2", "from": "Bank", "subject": "Offer"}]
    fired, watcher = _watch(clock, devices=lambda: set(attached), mail=lambda since: messages)
    watcher.tick()
    attached.add("Kingston DataTraveler")
    clock[0] += 31
    watcher.tick()
    clock[0] += 31
    watcher.tick()
    assert fired == [("Bill", {"subject": "Your statement", "sender": "Bank <a@bank.example>"}), ("Stick", {"device": "Kingston DataTraveler"})]


@pytest.mark.parametrize("when", [{"kind": "time", "at": "25:00"}, {"kind": "time", "every": 1}, {"kind": "file", "folder": "/nope"}, {"kind": "email"}, {}])
def test_bad_triggers_are_explained(when):
    if when == {"kind": "email"} and platform.system() == "Windows":  # the one system where Outlook can be asked
        assert automations.check(when)["kind"] == "email"
        return
    with pytest.raises(ValueError, match=r"\w+.*\."):
        automations.add("s1", "x", when)


# ---------- ask my PC ----------
@pytest.fixture
def papers(tmp_path):
    from openpyxl import Workbook

    folder = tmp_path / "Documents"
    (folder / ".ssh").mkdir(parents=True)
    (folder / "invoice_acme.txt").write_text("Invoice 42 from Acme for the kitchen tiles. Total 9,200")
    (folder / "invoice_old.txt").write_text("Invoice 7 from Bolt for the garden")
    (folder / "bank.txt").write_text("card 4111 1111 1111 1111, password: hunter2xyz, tiles")
    (folder / ".ssh" / "id_rsa").write_text("tiles key")
    book = Workbook()
    book.active.append(["Tiles", "Marble"])
    book.save(folder / "stock.xlsx")
    march, july = time.mktime((2026, 3, 12, 12, 0, 0, 0, 0, -1)), time.mktime((2026, 7, 2, 12, 0, 0, 0, 0, -1))
    os.utime(folder / "invoice_acme.txt", (march, march))
    os.utime(folder / "invoice_old.txt", (july, july))
    index.set_folders([str(folder)])
    index.refresh()
    return folder


NOW = time.mktime((2026, 12, 23, 12, 0, 0, 0, 0, -1))


def test_where_is_the_invoice_from_march(papers):
    found = index.search("where is the invoice from March?", now=NOW)
    assert [Path(f["path"]).name for f in found] == ["invoice_acme.txt"] and found[0]["modified"] == "2026-03-12"
    assert {Path(f["path"]).name for f in index.search("invoices", now=NOW)} == {"invoice_acme.txt", "invoice_old.txt"}
    assert Path(index.search("marble", now=NOW)[0]["path"]).name == "stock.xlsx"


def test_the_index_never_holds_secrets_or_key_files(papers):
    raw = (client.config_dir() / "search.db").read_bytes()
    assert b"4111 1111" not in raw and b"hunter2xyz" not in raw and b"tiles key" not in raw
    assert not any("id_rsa" in f["path"] for f in index.search("tiles", now=NOW))


def test_the_index_follows_changes_and_forgets_removed_folders(papers):
    assert index.refresh() == 0  # nothing changed: nothing is read again
    (papers / "invoice_acme.txt").unlink()
    (papers / "note.md").write_text("zebra")
    assert index.refresh() == 1 and index.search("acme") == [] and index.search("zebra")
    index.set_folders([])
    assert index.stats() == {"files": 0, "folders": []} and "off" in index.answer("zebra")


# ---------- teach once ----------
def test_teaching_makes_a_skill_with_blanks_and_leaves_passwords_out():
    r = teach.Recorder()
    r.press("invoke", "New customer", "Button", "Shop - CRM")
    r.typed("invoke", "Full name", "Edit", "Shop - CRM", "Asha")
    r.typed("invoke", "Full name", "Edit", "Shop - CRM", "Asha Rao")  # corrected before leaving the field
    r.typed("invoke", "Password", "Edit", "Shop - CRM", "hunter2")
    r.press("invoke", "Save", "Button", "Shop - CRM")
    skill = r.skill("Add a customer")
    assert [s["name"] for s in skill["steps"]] == ["invoke", "invoke", "hand_over", "invoke"]
    assert skill["params"] == [{"name": "full_name", "label": "Full name", "default": "Asha Rao"}]
    assert skill["steps"][1]["args"]["value"] == "{{full_name}}" and "hunter2" not in json.dumps(skill)


# ---------- updates ----------
@pytest.fixture
def release(tmp_path):
    sys.path.insert(0, str(Path(__file__).parents[1]))
    import release as tool

    sys.path.pop(0)
    private, public = tool.keygen()
    folder = tmp_path / "out"
    folder.mkdir()
    (folder / "OCADE-Companion-Windows.exe").write_text("new program")
    tool.sign("9.0.0", folder, private)
    return folder, public


def test_only_a_genuine_newer_update_is_accepted(release, tmp_path):
    folder, key = release
    fetch = lambda name: (folder / name).read_bytes()
    found = updater.available(fetch, "0.2.0", key)
    assert found["version"] == "9.0.0" and updater.available(fetch, "9.0.0", key) is None and updater.available(fetch, "9.1.0", key) is None
    assert updater.download(found, tmp_path / "dl", fetch, "Windows").read_text() == "new program"
    assert f"{hashlib.sha256(b'new program').hexdigest()}  OCADE-Companion-Windows.exe" in (folder / "SHA256SUMS").read_text()
    with pytest.raises(updater.Refused, match="fingerprint"):
        updater.download(found, tmp_path / "dl", lambda name: b"tampered", "Windows")
    with pytest.raises(updater.Refused, match="no release key"):
        updater.available(fetch, "0.2.0", "")
    forged = json.dumps({"version": "9.9.9", "files": {}}).encode()
    with pytest.raises(updater.Refused, match="not signed"):
        updater.genuine(forged, (folder / "companion.json.sig").read_bytes(), key)
    other = base64.b64encode(os.urandom(32)).decode()
    with pytest.raises(updater.Refused):
        updater.available(fetch, "0.2.0", other)


def _program(path, body):
    path.write_text(f"#!{sys.executable}\n{body}")
    path.chmod(0o755)
    return path


@pytest.mark.parametrize("body,works", [
    ("import pathlib,threading\npathlib.Path({mark!r}).write_text('9')\nthreading.Event().wait(5)", True),
    ("raise SystemExit(3)", False),  # crashes at once
    ("import threading\nthreading.Event().wait(30)", False),  # hangs without ever reporting that it works
])
def test_a_new_version_that_does_not_work_is_rolled_back(tmp_path, body, works):
    target, new = _program(tmp_path / "ocade", "print('old')"), _program(tmp_path / "new", body.format(mark=str(updater.healthy_mark())))
    started = []

    def start(path):
        started.append(subprocess.Popen([sys.executable, str(path)] if platform.system() == "Windows" else [str(path)]))
        return started[-1]

    assert updater.swap(new, target, start, wait=5 if works else 1.5) is works
    assert ("print('old')" in target.read_text()) is not works
    for process in started:
        process.kill()
        process.wait()


def test_a_file_that_is_no_program_is_rolled_back(tmp_path):
    target, new = _program(tmp_path / "ocade", "print('old')"), tmp_path / "new"
    new.write_bytes(b"\x00\x01garbage")
    assert updater.swap(new, target, wait=1) is False and "print('old')" in target.read_text()


# ---------- actions sent from ocade.in ----------
def test_local_actions_answer_with_a_sentence_not_a_crash():
    assert local.do("t", {"id": "1", "goal": "{}"}, "nope") == ("failed", "This Companion is too old for that. Update it and try again.")
    assert local.do("t", {"id": "1", "goal": '{"id":"x"}'}, "skill")[0] == "failed"
    assert local.do("t", {"id": "1", "goal": '{"skill":"x","when":{}}'}, "automation") == ("failed", "Choose a skill that is saved on this computer.")
    skill = skills.put(skills.new("List", [{"name": "write_file", "args": {"path": "l.txt", "content": "x"}}]))
    exported = json.loads(local.do("t", {"id": "1", "goal": json.dumps({"id": skill["id"]})}, "export")[1])
    assert exported["problems"] == [] and exported["permissions"] == ["Create or change files in your OCADE folder"]
    status, said = local.do("t", {"id": "1", "goal": json.dumps({"skill": exported["skill"]})}, "import")
    assert status == "done" and "Create or change files" in said


def test_a_saved_skill_runs_with_no_account_and_no_internet(tmp_path):
    from ocade_companion import agent, tools

    tools.use_workspace(str(tmp_path / "ws"))
    skill = skills.put(skills.new("List", [{"name": "write_file", "args": {"path": "{{file}}.txt", "content": "milk"}}], [{"name": "file", "label": "File", "default": "shopping"}]))
    status, result = agent.run_task("", {"id": "local-1", "goal": json.dumps({"id": skill["id"], "values": {"file": "list"}}), "scope": ["do:skill"]}, log=lambda *_: None)
    assert status == "done" and "no model" in result and (tmp_path / "ws" / "list.txt").read_text() == "milk"
    tools._chosen.clear()
