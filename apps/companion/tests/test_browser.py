"""The background browser: a real headless Chromium, driven over DevTools, never a window or the mouse."""

from __future__ import annotations

import http.server
import os
import platform
import threading
from pathlib import Path

import pytest
from conftest import until

from ocade_companion import agent, browser, guard, skills, teach, team, tools

PAGE = b"""<!doctype html><title>Shop</title>
<label for=q>Search</label><input id=q name=q placeholder="Find a product">
<button onclick="document.getElementById('out').innerText = 'Found ' + document.getElementById('q').value">Go</button>
<p id=out>Nothing yet</p><a href="/two">Next page</a>"""


NAGGY = b"""<!doctype html><title>News</title><h1>Headline</h1>
<div role=dialog aria-label="We value your privacy"><p>We use cookies to improve the site.</p>
<button onclick="this.parentNode.remove(); document.title='rejected'">Reject all</button><button>Accept all</button></div>
<button onclick="document.getElementById('r').innerText = confirm('Delete this draft?') ? 'deleted' : 'kept'">Delete draft</button>
<button onclick="alert('Saved!'); document.getElementById('r').innerText='alerted'">Save</button><p id=r>-</p>"""


FIELDS = b"""<title>Form</title><label for=t>Title</label><input id=t><label for=c>City</label>
<select id=c><option>Delhi<option>Pune</select><button type=button onclick="document.getElementById('out').textContent =
document.getElementById('t').value + ' in ' + document.getElementById('c').value">Show</button><p id=out></p>"""


class _Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = {"/": PAGE, "/naggy": NAGGY, "/fields": FIELDS, "/records": RECORDS}.get(self.path, b"<title>Two</title><h1>Second page</h1>")
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def _local_browser() -> str | None:
    for path in ("/opt/pw-browsers/chromium-1243/chrome-linux64/chrome",):
        if Path(path).is_file():
            return path
    try:
        return browser.find_browser()
    except FileNotFoundError:
        return None


@pytest.fixture
def site(monkeypatch):
    found = _local_browser()
    if not found:
        pytest.skip("no Chromium-family browser on this computer")
    monkeypatch.setattr(browser, "find_browser", lambda: found)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()
    browser.stop()


def test_browse_fill_click_and_read_without_a_window(site):
    assert tools.run("browser", {"action": "open", "url": site + "/"}) == (True, f"opened 'Shop' at {site}/")
    assert browser._state["process"].poll() is None
    ok, look = tools.run("browser", {"action": "look"})
    assert ok and 'button[submit] "Go"' in look and 'a "Next page"' in look
    assert tools.run("browser", {"action": "fill", "target": "Search", "text": "coffee"})[0]
    ok, out = tools.run("browser", {"action": "click", "target": "go"})
    assert ok and "clicked 'Go'" in out
    assert tools.run("browser", {"action": "read", "target": "#out"}) == (True, "Found coffee")
    ok, out = tools.run("browser", {"action": "click", "target": "Next page"})
    assert ok and out.endswith("/two")
    assert "Second page" in tools.run("browser", {"action": "read"})[1]
    assert tools.run("browser", {"action": "back"})[1].endswith(f"{site}/")


def test_each_swarm_agent_browses_in_its_own_tab(site):
    for role, path in (("Worker 1", "/"), ("Worker 2", "/two")):
        tools.set_agent(role, team.COLOURS[role], background=True)
        try:
            ok, out = tools.run("browser", {"action": "open", "url": site + path})
            assert ok, out
        finally:
            tools.set_agent("", "")
    assert set(browser._state["tabs"]) == {"Worker 1", "Worker 2"}
    tools.set_agent("Worker 1", "#10b981", background=True)
    try:
        assert tools.run("browser", {"action": "read", "target": "#out"}) == (True, "Nothing yet")
    finally:
        tools.set_agent("", "")


def test_browser_explains_mistakes(site):
    ok, out = tools.run("browser", {"action": "open", "url": site + "/"})
    assert ok, out
    ok, out = tools.run("browser", {"action": "click", "target": "Checkout"})
    assert not ok and "nothing on the page matches" in out
    ok, out = tools.run("browser", {"action": "fly"})
    assert not ok and "action must be one of" in out
    assert not tools.run("browser", {"action": "open"})[0]


def test_page_pop_ups_never_block_the_agent(site):
    ok, out = tools.run("browser", {"action": "open", "url": site + "/naggy"})
    assert ok and "cleared pop-up 'We value your privacy'" in out and "'Reject all'" in out
    assert tools.run("browser", {"action": "read", "target": "title"})[1] in ("rejected", "")
    ok, out = tools.run("browser", {"action": "click", "target": "Delete draft"})
    assert ok and "confirm 'Delete this draft?'; OCADE answered Cancel" in out
    assert tools.run("browser", {"action": "read", "target": "#r"}) == (True, "kept")
    ok, out = tools.run("browser", {"action": "click", "target": "Delete draft", "confirm": True})
    assert ok and "answered OK" in out
    assert tools.run("browser", {"action": "read", "target": "#r"}) == (True, "deleted")
    ok, out = tools.run("browser", {"action": "click", "target": "Save"})
    assert ok and "alert 'Saved!'" in out
    assert tools.run("browser", {"action": "read", "target": "#r"}) == (True, "alerted")


def test_fields_are_found_by_their_words_and_lists_take_a_choice(site):
    """"Title" is the field with that label, not the page's <title>; a drop-down takes one of its own choices."""
    assert tools.run("browser", {"action": "open", "url": site + "/fields"})[0]
    assert tools.run("browser", {"action": "fill", "target": "Title", "text": "Monday"})[0]
    assert tools.run("browser", {"action": "fill", "target": "City", "text": "pune"})[0]
    assert tools.run("browser", {"action": "click", "target": "Show"})[0]
    assert tools.run("browser", {"action": "read", "target": "#out"}) == (True, "Monday in Pune")
    ok, out = tools.run("browser", {"action": "fill", "target": "City", "text": "Paris"})
    assert not ok and "Delhi" in out


@pytest.mark.skipif(not os.environ.get("DISPLAY") and platform.system() == "Linux", reason="needs a screen for the visible browser")
def test_a_job_shown_once_in_the_browser_is_repeated_with_no_model(site, monkeypatch):
    """The person's real clicks and keys on a page become a skill; replaying it fills the same form with a new value."""
    recorded = {}
    connect = browser.visible_tab
    monkeypatch.setattr(browser, "visible_tab", lambda url: recorded.setdefault("tab", connect(url)))
    teach.start(site + "/fields")
    person = browser.Tab(recorded["tab"].address)

    def press(selector):
        x, y = person.run(f"(() => {{ const r = document.querySelector({selector!r}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()")
        for kind in ("mousePressed", "mouseReleased"):
            person.send("Input.dispatchMouseEvent", type=kind, x=x, y=y, button="left", clickCount=1)

    press("#t")
    person.send("Input.insertText", text="Monday")
    press("button")
    until(lambda: len(teach._session["recorder"].steps) >= 3)
    skill = teach.finish("Name the day")
    assert [s["args"]["action"] for s in skill["steps"]] == ["open", "fill", "click"] and skill["params"][0]["default"] == "Monday"
    monkeypatch.setattr(agent, "_plan", lambda *_: pytest.fail("a replay must not call the model"))
    worker = agent.Agent("", "taught", "Name the day", log=lambda *_: None)
    worker.shared.session.permission = "full"
    outcome, hint = worker.play(skill, {skill["params"][0]["name"]: "Friday"})
    assert outcome and outcome[0] == "done", (outcome, hint)
    assert tools.run("browser", {"action": "read", "target": "#out"}) == (True, "Friday in Delhi")


RECORDS = b"""<!doctype html><title>Contacts</title><label for=n>Name</label><input id=n><button onclick="add()">Save</button><p id=out>Asha Rao</p>
<script>function add() { const n = document.getElementById('n').value;
document.getElementById('out').innerText += n === 'Bad' ? ' Bad is invalid' : n === 'Lost' ? '' : ' ' + n; }</script>"""


def _go(monkeypatch, goal, replies, rule="always"):
    """One task with these replies from the model. Returns its outcome and what the model was given each time."""
    given, left = [], iter(replies)

    def plan(_token, _task, contents):
        given.append(str(contents[-1]))
        return {"parts": [{"functionCall": {"name": n, "args": a}} for n, a in next(left)]}

    monkeypatch.setattr(agent, "_plan", plan)
    monkeypatch.setitem(agent._shared, goal, agent.Shared("", goal, guard.Session({"127.0.0.1": rule})))
    return agent.work("", goal, goal, log=lambda *_: None), given


def _add(name, expect, *look):
    return [("browser", {"action": "fill", "target": "Name", "text": name}), ("browser", {"action": "click", "target": "Save"}),
            *(look or [("browser", {"action": "read"})]), ("finish", {"summary": "added", "expect": expect})]


def test_finish_in_the_same_reply_counts_only_when_the_page_proves_it(site, monkeypatch):
    opened = [("browser", {"action": "open", "url": site + "/records"}), ("browser", {"action": "look"})]
    later = [("finish", {"summary": "looked"})]
    (status, result), given = _go(monkeypatch, "add Meera", [opened, _add("Meera", ["Meera"])])
    assert (status, len(given)) == ("done", 2) and "Checked on the page: Meera" in result
    for name, expect, why, look in (
        ("Lost", ["Lost"], "does not show 'lost'", ()),
        ("Omar", ["Asha Rao"], "proves nothing", ()),
        ("Bad", ["Bad"], "problem", ()),
        ("Tara", [], "have not seen", ()),
        ("Lost", ["Lost"], "have not seen", [("browser", {"action": "read", "target": "Name"})]),  # only what was typed
    ):
        (status, result), given = _go(monkeypatch, f"add {name} {why} {len(look)}", [opened, _add(name, expect, *look), later])
        assert (status, result, len(given)) == ("done", "looked", 3) and why in given[2]


def test_the_page_left_open_is_in_the_first_plan_and_a_saved_skill_still_opens_it(site, monkeypatch):
    tools.run("browser", {"action": "open", "url": site + "/records"})
    outcome, given = _go(monkeypatch, "add Kiran", [_add("Kiran", ["Kiran"])])
    assert outcome[0] == "done" and "Contacts" in given[0]
    assert skills.for_goal("add Kiran")["steps"][0]["args"] == {"action": "open", "url": site + "/records"}
    # A site this task may not use without a question is not mentioned.
    _, given = _go(monkeypatch, "something else", [[("finish", {"summary": "ok"})]], rule="deny")
    assert "Contacts" not in given[0]
    monkeypatch.setattr(browser, "FRESH", 0)
    _, given = _go(monkeypatch, "much later", [[("finish", {"summary": "ok"})]])
    assert "Contacts" not in given[0]
