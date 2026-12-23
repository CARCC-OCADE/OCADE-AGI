"""Teach once: the person does a job once and OCADE writes down which controls they used, never a video or picture.
Typed text becomes a blank to fill in next time. Password, code and card fields are not recorded at all."""

from __future__ import annotations

import json
import re
import threading
import time

from . import secrets, skills


class Recorder:
    """Collects steps in the order they happened and turns them into a skill."""

    def __init__(self) -> None:
        self.steps: list[dict] = []
        self.params: list[dict] = []
        self.skipped = 0
        self._lock = threading.Lock()

    def press(self, tool: str, name: str, role: str, window: str) -> None:
        with self._lock:
            if tool == "browser":
                self.steps.append({"name": "browser", "args": {"action": "click", "target": name}, "role": role, "window": window})
            else:
                self.steps.append({"name": "invoke", "args": {"name": name, "action": "click", "kind": role, "window": window}, "role": role, "window": window})

    def open(self, url: str) -> None:
        with self._lock:
            self.steps.append({"name": "browser", "args": {"action": "open", "url": url}})

    def typed(self, tool: str, name: str, role: str, window: str, text: str, secret: bool = False) -> None:
        if secret or secrets.is_secret_field(name) or secrets.holds_secret(text):
            with self._lock:
                self.skipped += 1
                self.steps.append({"name": "hand_over", "args": {"what": f"Fill in {name or 'the hidden field'}", "window": window}})
            return
        with self._lock:
            field = "target" if tool == "browser" else "name"
            last = self.steps[-1] if self.steps else None
            if last and last["args"].get(field) == name and "{{" in json.dumps(last["args"]):
                self.params[-1]["default"] = text  # still typing in the same field
                return
            blank = self._blank(name)
            self.params.append({"name": blank, "label": name or "Text", "default": text})
            args = {"action": "fill", "target": name, "text": f"{{{{{blank}}}}}"} if tool == "browser" else \
                {"name": name, "action": "set", "value": f"{{{{{blank}}}}}", "kind": role, "window": window}
            self.steps.append({"name": tool, "args": args, "role": role, "window": window})

    def _blank(self, name: str) -> str:
        base = re.sub(r"[^\w]+", "_", name.lower()).strip("_")[:30] or "text"
        taken = {p["name"] for p in self.params}
        return next(n for n in (base, *(f"{base}_{i}" for i in range(2, 100))) if n not in taken)

    def skill(self, name: str) -> dict:
        if not self.steps:
            raise ValueError("Nothing was recorded. Start again, do the job once, then select Finish.")
        return skills.put(skills.new(name, self.steps, self.params, goal=name, source="taught"))


# ---------- web pages ----------
WATCH = """
(() => {
  if (window.__ocadeWatching) return; window.__ocadeWatching = true;
  FACTS
  const words = (el) => (el.labels?.[0]?.innerText || el.getAttribute('aria-label') || el.placeholder || el.innerText || el.value || el.name || '').trim().slice(0, 80);
  const tell = (what) => window.__ocadeTell(JSON.stringify(what));
  addEventListener('click', (e) => {
    const el = e.target.closest('a,button,[role=button],[role=link],[role=menuitem],input[type=submit],input[type=button],input[type=checkbox],input[type=radio],summary');
    if (el) tell({ kind: 'press', name: words(el), role: el.tagName.toLowerCase() + (el.type ? `[${el.type}]` : '') });
  }, true);
  addEventListener('change', (e) => {
    const el = e.target;
    if (el.matches('input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),textarea,select'))
      tell({ kind: 'typed', name: el.labels?.[0]?.innerText.trim() || el.getAttribute('aria-label') || el.placeholder || el.name || '', role: el.tagName.toLowerCase() + (el.type ? `[${el.type}]` : ''),
        text: secret(el) ? '' : el.value, secret: secret(el) });
  }, true);
})()
"""


class PageWatcher:
    """Watches a page the person uses in a browser OCADE opened for teaching."""

    def __init__(self, tab, recorder: Recorder):
        from .browser import _FACTS

        self.tab, self.recorder = tab, recorder
        self._stop = threading.Event()
        script = WATCH.replace("FACTS", _FACTS)
        tab.send("Runtime.enable")
        tab.send("Runtime.addBinding", name="__ocadeTell")
        tab.send("Page.addScriptToEvaluateOnNewDocument", source=script)
        tab.run(script)
        recorder.open(tab.run("location.href"))
        self._thread = threading.Thread(target=self._listen, daemon=True)
        self._thread.start()

    def _listen(self) -> None:
        import websocket

        self.tab.socket.settimeout(0.2)
        while not self._stop.is_set():
            try:
                message = json.loads(self.tab.socket.recv())
            except websocket.WebSocketTimeoutException:
                continue
            except (websocket.WebSocketException, OSError, ValueError):
                return  # the person closed the page
            if message.get("method") == "Runtime.bindingCalled":
                seen = json.loads(message["params"]["payload"])
                if seen["kind"] == "press":
                    self.recorder.press("browser", seen["name"], seen["role"], "")
                else:
                    self.recorder.typed("browser", seen["name"], seen["role"], "", seen["text"], seen["secret"])

    def close(self) -> None:
        self._stop.set()
        self._thread.join(2)


# ---------- Windows apps ----------
class AppWatcher:
    """Notes which control is under each click and what a field holds when the person leaves it."""

    def __init__(self, recorder: Recorder):
        self.recorder = recorder
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._watch, daemon=True)
        self._thread.start()

    def _watch(self) -> None:
        import ctypes
        from ctypes import wintypes

        from . import screen, uia

        user32 = ctypes.windll.user32
        down, field, before = False, None, ""
        with screen._uia():
            user32.GetAsyncKeyState(1)  # forget the click that started the recording
            while not self._stop.is_set():
                time.sleep(0.01)
                state = user32.GetAsyncKeyState(1)
                pressed = bool(state & 0x8001)  # held now, or tapped and let go since the last look
                if pressed and not down:
                    spot = wintypes.POINT()
                    user32.GetCursorPos(ctypes.byref(spot))
                    node, title = uia.at(spot.x, spot.y), screen.where()[0]
                    self._leave(field, before)
                    field = None
                    if title == "OCADE Companion":  # a click on Finish is not part of the job
                        node = None
                    if node and node.kind in ("Edit", "Document", "ComboBox"):
                        field, before = (node, title), node.value
                    elif node and node.name:
                        self.recorder.press("invoke", node.name, node.kind, title)
                down = bool(state & 0x8000)
            self._leave(field, before)

    def _leave(self, field, before: str) -> None:
        if not field:
            return
        from . import uia

        node, title = field
        try:
            now = uia.reread(node)
        except uia.GONE:  # the window closed with the field in it
            return
        if now.secret or now.value != before:
            self.recorder.typed("invoke", node.name, node.kind, title, now.value, now.secret)

    def close(self) -> None:
        self._stop.set()
        self._thread.join(3)


_session: dict = {}


def start(url: str = "") -> str:
    """Begins recording: a web page when an address is given, else the apps on this Windows computer."""
    from . import browser, tools

    if _session:
        raise RuntimeError("OCADE is already recording. Finish or cancel that first.")
    recorder = Recorder()
    if url:
        watcher = PageWatcher(browser.visible_tab(url), recorder)
    elif tools.screen.available():
        watcher = AppWatcher(recorder)
    else:
        raise RuntimeError("Recording apps needs Windows. On this computer you can teach a web page: give its address.")
    _session.update(recorder=recorder, watcher=watcher)
    return "Recording. Do the job once, then select Finish. Passwords are not recorded."


def finish(name: str) -> dict:
    if not _session:
        raise RuntimeError("Nothing is being recorded.")
    recorder, watcher = _session["recorder"], _session["watcher"]
    _session.clear()
    watcher.close()
    return recorder.skill(name)


def cancel() -> None:
    if _session:
        _session["watcher"].close()
        _session.clear()
