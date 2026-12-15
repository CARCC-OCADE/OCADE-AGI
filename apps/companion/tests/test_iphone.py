"""The iPhone tools against a stand-in WebDriverAgent that records what it was asked."""

import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from ocade_companion.iphone import WDA, tools_for

TREE = {"type": "XCUIElementTypeApplication", "rect": {"x": 0, "y": 0, "width": 390, "height": 844}, "children": [
    {"type": "XCUIElementTypeCell", "label": "General", "isEnabled": True, "rect": {"x": 0, "y": 100, "width": 390, "height": 44}},
    {"type": "XCUIElementTypeOther", "label": "decor", "rect": {"x": 0, "y": 0, "width": 10, "height": 10}},
]}


def serve_fake():
    calls = []

    class Handler(BaseHTTPRequestHandler):
        def _reply(self, value):
            body = json.dumps(value).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            calls.append(("GET", self.path, None))
            if self.path == "/status":
                return self._reply({"value": {"ready": True}})
            if self.path.startswith("/source"):
                return self._reply({"value": TREE})
            return self._reply({"value": {"width": 390, "height": 844}})

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"] or 0)) or b"{}")
            calls.append(("POST", self.path, body))
            return self._reply({"sessionId": "s1", "value": None})

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, calls


def test_reads_screen_taps_by_index_and_opens_known_apps():
    server, calls = serve_fake()
    try:
        wda = WDA(f"http://127.0.0.1:{server.server_port}")
        wda.start(wait=5)
        run = tools_for(wda)
        ok, screen = run("read_screen", {})
        assert ok and "[0] Cell 'General' at (195,122)" in screen and "decor" not in screen
        assert run("tap", {"index": 0}) == (True, "tapped (195,122)")
        tap = next(c for c in calls if c[1] == "/session/s1/actions")[2]
        assert tap["actions"][0]["actions"][0] == {"type": "pointerMove", "duration": 0, "x": 195, "y": 122}
        assert run("open_app", {"name": "Settings"})[0]
        assert ("POST", "/session/s1/wda/apps/launch", {"bundleId": "com.apple.Preferences"}) in calls
        assert run("tap", {"index": 9})[0] is False  # an index the screen never showed is an error, not a crash
        assert run("nope", {}) == (False, "unknown tool nope")
    finally:
        server.shutdown()
