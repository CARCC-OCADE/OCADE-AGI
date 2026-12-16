"""Web pages in the background, through the Chrome DevTools Protocol: no window, no mouse, no keyboard.

OCADE starts its own headless Chrome, Edge or Chromium with a separate profile in the Companion settings
folder, so it never touches the person's open browser. Each agent gets its own tab, so ten Swarm workers can
browse at once. Elements are found by CSS selector or by the words a person sees (text, label, placeholder,
aria-label) and clicked or filled through the page itself, in milliseconds."""

from __future__ import annotations

import json
import os
import platform
import shutil
import subprocess
import threading
import time
import urllib.request
from pathlib import Path

ACTIONS = ("open", "look", "click", "fill", "read", "back")
START_LIMIT = 20.0  # seconds to wait for the browser to start
LOAD_LIMIT = 20.0  # seconds to wait for a page to load
MAX_TEXT = 6000
MAX_ITEMS = 80

_lock = threading.Lock()
_state: dict = {"process": None, "port": 0, "tabs": {}}

# Finds an element by selector or by what a person sees, scrolls it into view and returns it.
_FIND = """
(target) => {
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  try { const hit = document.querySelector(target); if (hit) return hit; } catch (e) {}
  const want = target.trim().toLowerCase();
  const words = (el) => [el.innerText, el.value, el.getAttribute('aria-label'), el.getAttribute('placeholder'),
    el.getAttribute('title'), el.getAttribute('name'), el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText]
    .filter(Boolean).map((w) => String(w).trim().toLowerCase());
  const all = [...document.querySelectorAll('a,button,input,textarea,select,[role],[onclick],label,summary,[contenteditable]')].filter(seen);
  const hit = all.find((el) => words(el).includes(want)) || all.find((el) => words(el).some((w) => w.includes(want)));
  return hit && hit.tagName === 'LABEL' && hit.control ? hit.control : hit || null;
}
"""

_LOOK = """
(() => {
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const items = [...document.querySelectorAll('a,button,input,textarea,select,[role=button],[role=link],[contenteditable]')]
    .filter(seen).slice(0, LIMIT).map((el) => {
      const kind = el.tagName.toLowerCase() + (el.type ? `[${el.type}]` : '');
      const name = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.value || '').trim().slice(0, 60);
      return `${kind} ${JSON.stringify(name)}`;
    });
  return `${document.title} - ${location.href}\\n` + items.join('\\n');
})()
"""


def find_browser() -> str:
    """The first Chromium-family browser on this computer: Chrome, Edge, Chromium or Brave."""
    names = ("chrome", "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "msedge",
             "microsoft-edge", "brave", "brave-browser")
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    system = platform.system()
    if system == "Windows":
        roots = [os.environ.get(k, "") for k in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")]
        tails = (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe",
                 r"BraveSoftware\Brave-Browser\Application\brave.exe")
        candidates = [Path(root) / tail for root in roots if root for tail in tails]
    elif system == "Darwin":
        candidates = [Path("/Applications") / app for app in (
            "Google Chrome.app/Contents/MacOS/Google Chrome", "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "Chromium.app/Contents/MacOS/Chromium", "Brave Browser.app/Contents/MacOS/Brave Browser")]
    else:
        candidates = []
    for path in candidates:
        if path.is_file():
            return str(path)
    raise FileNotFoundError("no Chrome, Edge, Chromium or Brave found; install one to browse in the background")


def _start() -> int:
    """Starts the background browser once and returns its DevTools port."""
    process = _state["process"]
    if process is not None and process.poll() is None:
        return _state["port"]
    from .client import config_dir

    profile = config_dir() / "browser"
    profile.mkdir(parents=True, exist_ok=True)
    marker = profile / "DevToolsActivePort"
    marker.unlink(missing_ok=True)
    args = [find_browser(), "--headless=new", "--remote-debugging-port=0", f"--user-data-dir={profile}",
            "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1366,900"]
    if getattr(os, "geteuid", lambda: 1)() == 0:
        args.append("--no-sandbox")  # Chromium refuses to start as root (containers, CI) with its sandbox
    _state["process"] = subprocess.Popen(args + ["about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + START_LIMIT
    while time.monotonic() < deadline:
        lines = marker.read_text().split() if marker.is_file() else []
        if lines and lines[0].isdigit() and _answers(int(lines[0])):
            _state["port"], _state["tabs"] = int(lines[0]), {}
            return _state["port"]
        time.sleep(0.05)
    stop()
    raise TimeoutError("the background browser did not start")


def _answers(port: int) -> bool:
    """True once DevTools serves requests; the port file can appear a moment before it listens."""
    try:
        return bool(_http(port, "/json/version"))
    except (OSError, ValueError):
        return False


def stop() -> None:
    """Closes the background browser, letting it shut down cleanly so its profile is free for the next start."""
    process = _state["process"]
    if process is not None and process.poll() is None:
        try:
            Tab(_http(_state["port"], "/json/version")["webSocketDebuggerUrl"]).send("Browser.close")
            process.wait(5)
        except Exception:  # health: allow BLE001 -- any failure falls through to terminate below
            pass
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(5)
        except subprocess.TimeoutExpired:
            process.kill()
    _state.update(process=None, port=0, tabs={})


def _http(port: int, path: str, method: str = "GET") -> dict:
    request = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method)
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.loads(response.read() or b"{}")


class Tab:
    """One page, driven over its DevTools websocket."""

    def __init__(self, socket_url: str) -> None:
        import websocket

        self.socket = websocket.create_connection(socket_url, timeout=30, suppress_origin=True)
        self.next = 0

    def send(self, method: str, **params) -> dict:
        self.next += 1
        self.socket.send(json.dumps({"id": self.next, "method": method, "params": params}))
        while True:
            message = json.loads(self.socket.recv())
            if message.get("id") == self.next:
                if "error" in message:
                    raise RuntimeError(message["error"].get("message", "DevTools error"))
                return message.get("result", {})

    def run(self, expression: str):
        result = self.send("Runtime.evaluate", expression=expression, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in result:
            details = result["exceptionDetails"]
            raise RuntimeError(details.get("exception", {}).get("description") or details.get("text", "page script failed"))
        return result.get("result", {}).get("value")

    def settle(self) -> None:
        deadline = time.monotonic() + LOAD_LIMIT
        while time.monotonic() < deadline:
            try:
                if self.run("document.readyState") == "complete":
                    return
            except RuntimeError:
                pass  # the page is mid-navigation
            time.sleep(0.05)


def _tab(role: str) -> Tab:
    with _lock:
        port = _start()
        tab = _state["tabs"].get(role)
        if tab is None:
            target = _http(port, "/json/new?about:blank", "PUT")
            tab = _state["tabs"][role] = Tab(target["webSocketDebuggerUrl"])
            tab.send("Page.enable")
        return tab


def _element(tab: Tab, target: str, then: str):
    if not target.strip():
        raise ValueError("say which element: a CSS selector or the words on it")
    found = tab.run(f"(() => {{ const el = ({_FIND})({json.dumps(target)}); if (!el) return null; "
                    f"el.scrollIntoView({{block: 'center'}}); {then} }})()")
    if found is None:
        raise LookupError(f"nothing on the page matches {target!r}; use look to see what is there")
    return found


def _open(tab: Tab, url: str, **_) -> str:
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    tab.send("Page.navigate", url=url)
    tab.settle()
    return f"opened {tab.run('document.title')!r} at {tab.run('location.href')}"


def _look(tab: Tab, **_) -> str:
    return tab.run(_LOOK.replace("LIMIT", str(MAX_ITEMS)))[:MAX_TEXT]


def _click(tab: Tab, target: str = "", **_) -> str:
    name = _element(tab, target, "el.click(); return (el.innerText || el.value || el.tagName).trim().slice(0, 60);")
    time.sleep(0.05)
    tab.settle()
    return f"clicked {name!r}; now at {tab.run('location.href')}"


def _fill(tab: Tab, target: str = "", text: str = "", submit: bool = False, **_) -> str:
    setter = ("const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; "
              "if (el.isContentEditable) el.innerText = TEXT; "
              "else Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, TEXT); "
              "el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true})); "
              "if (SUBMIT) { if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(); } "
              "return el.name || el.id || el.tagName;").replace("TEXT", json.dumps(text)).replace("SUBMIT", json.dumps(submit))
    name = _element(tab, target, setter)
    if submit:
        time.sleep(0.05)
        tab.settle()
    return f"filled {name!r} with {len(text)} characters" + (" and submitted" if submit else "")


def _read(tab: Tab, target: str = "", **_) -> str:
    if target:
        return str(_element(tab, target, "return el.innerText || el.value || '';"))[:MAX_TEXT]
    return str(tab.run("document.body ? document.body.innerText : ''"))[:MAX_TEXT]


def _back(tab: Tab, **_) -> str:
    tab.run("history.back()")
    time.sleep(0.05)
    tab.settle()
    return f"back at {tab.run('location.href')}"


DO = {"open": _open, "look": _look, "click": _click, "fill": _fill, "read": _read, "back": _back}


def browser(action: str, url: str = "", target: str = "", text: str = "", submit: bool = False) -> str:
    """open a URL, look at the page's controls, click or fill one by selector or visible words, read text,
    or go back, all in a hidden browser tab of this agent's own."""
    if action not in DO:
        raise ValueError(f"action must be one of {', '.join(ACTIONS)}")
    if action == "open" and not url:
        raise ValueError("open needs a url")
    from .tools import agent_role

    return DO[action](_tab(agent_role() or "OCADE"), url=url, target=target, text=text, submit=submit)
