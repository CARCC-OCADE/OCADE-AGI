"""The background browser: a real headless Chromium, driven over DevTools, never a window or the mouse."""

from __future__ import annotations

import http.server
import threading
from pathlib import Path

import pytest

from ocade_companion import browser, team, tools

PAGE = b"""<!doctype html><title>Shop</title>
<label for=q>Search</label><input id=q name=q placeholder="Find a product">
<button onclick="document.getElementById('out').innerText = 'Found ' + document.getElementById('q').value">Go</button>
<p id=out>Nothing yet</p><a href="/two">Next page</a>"""


NAGGY = b"""<!doctype html><title>News</title><h1>Headline</h1>
<div role=dialog aria-label="We value your privacy"><p>We use cookies to improve the site.</p>
<button onclick="this.parentNode.remove(); document.title='rejected'">Reject all</button><button>Accept all</button></div>
<button onclick="document.getElementById('r').innerText = confirm('Delete this draft?') ? 'deleted' : 'kept'">Delete draft</button>
<button onclick="alert('Saved!'); document.getElementById('r').innerText='alerted'">Save</button><p id=r>-</p>"""


class _Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = {"/": PAGE, "/naggy": NAGGY}.get(self.path, b"<title>Two</title><h1>Second page</h1>")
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
