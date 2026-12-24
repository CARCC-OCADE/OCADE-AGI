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
START_LIMIT = 45.0  # seconds to wait for the browser to start
LOAD_LIMIT = 20.0  # seconds to wait for a page to load
MAX_TEXT = 6000
FRESH = 600.0  # seconds a page left open still says something about the next task
MAX_ITEMS = 80

_lock = threading.Lock()
_state: dict = {"process": None, "shown": None, "port": 0, "tabs": {}}

# Finds an element by selector or by what a person sees, scrolls it into view and returns it.
_FIND = """
(target, typing) => {
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // A plain word is what a person sees, not a tag: "Title" is a field, never <title>.
  if (/[^a-z ]/i.test(target.trim())) try { const hit = document.querySelector(target); if (hit) return hit; } catch (e) {}
  const want = target.trim().toLowerCase();
  const words = (el) => [el.innerText, el.value, el.getAttribute('aria-label'), el.getAttribute('placeholder'),
    el.getAttribute('title'), el.getAttribute('name'), el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText]
    .filter(Boolean).map((w) => String(w).trim().toLowerCase());
  const all = [...document.querySelectorAll(typing ? 'input,textarea,select,[role=textbox],[role=searchbox],[role=combobox],label,[contenteditable]'
    : 'a,button,input,textarea,select,[role],[onclick],label,summary,[contenteditable]')].filter(seen);
  const hit = all.find((el) => words(el).includes(want)) || all.find((el) => words(el).some((w) => w.includes(want)))
    || (/^[a-z]+[0-9]?$/.test(target.trim()) ? document.querySelector(target.trim()) : null);
  return hit && hit.tagName === 'LABEL' && hit.control ? hit.control : hit || null;
}
"""

# What the page itself says about an element: its words, whether it takes a secret, and whether its form sends.
_FACTS = """
const secret = (el) => el.type === 'password' || /cc-|one-time-code|password/.test(el.autocomplete || '')
  || /passw|passcode|\\botp\\b|one.?time|verification code|cvv|cvc|card.?number/i.test([el.name, el.id, el.placeholder, el.getAttribute('aria-label')].join(' '));
"""
_PEEK = _FACTS + """
  const form = el.form || el.closest('form');
  const sends = !!form && (form.method || 'get').toLowerCase() !== 'get';
  const search = !!form && (form.getAttribute('role') === 'search' || !!form.querySelector('input[type=search]'));
  const submits = !!form && (el.type === 'submit' || el.tagName === 'BUTTON' && el.type !== 'button');
  return { label: [el.innerText || el.value || '', el.getAttribute('aria-label') || '', el.title || '', el.querySelector?.('img[alt]')?.alt || '', el.querySelector?.('svg title')?.textContent || '', submits ? (form.getAttribute('aria-label') || '') : '',
      (el.href || '').startsWith('mailto:') ? 'send' : ''].join(' ').trim().slice(0, 300),
    secret: secret(el), posts: search ? false : form ? sends || !form.getAttribute('action') : true };
"""

_LOOK = """
(() => {
  FACTS
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const items = [...document.querySelectorAll('a,button,input,textarea,select,[role=button],[role=link],[contenteditable]')]
    .filter(seen).slice(0, LIMIT).map((el) => {
      const kind = el.tagName.toLowerCase() + (el.type ? `[${el.type}]` : '');
      const name = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || (secret(el) ? '' : el.value) || '').trim().slice(0, 60);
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
    _state["tabs"] = {}
    _state["port"] = _launch("browser")
    return _state["port"]


def _launch(profile_name: str, headless: bool = True) -> int:
    from .client import config_dir

    profile = config_dir() / profile_name
    profile.mkdir(parents=True, exist_ok=True)
    marker = profile / "DevToolsActivePort"
    _remove(marker)
    args = [find_browser(), "--remote-debugging-port=0", f"--user-data-dir={profile}",
            "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1366,900"]
    if headless:
        args.append("--headless=new")
    if getattr(os, "geteuid", lambda: 1)() == 0:
        args.append("--no-sandbox")  # Chromium refuses to start as root (containers, CI) with its sandbox
    process = subprocess.Popen(args + ["about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    _state["process" if headless else "shown"] = process
    deadline = time.monotonic() + START_LIMIT
    while time.monotonic() < deadline:
        try:
            lines = marker.read_text().split() if marker.is_file() else []
        except OSError:  # Windows: Chromium is still writing it
            lines = []
        if lines and lines[0].isdigit() and _answers(int(lines[0])):
            return int(lines[0])
        time.sleep(0.05)
    process.kill()
    raise TimeoutError("the browser did not start")


def _answers(port: int) -> bool:
    """True once DevTools serves requests; the port file can appear a moment before it listens."""
    try:
        return bool(_http(port, "/json/version"))
    except (OSError, ValueError):
        return False


def _remove(path, wait: float = 10.0) -> None:
    """Deletes a file a closing browser may still hold open on Windows, waiting for it to let go."""
    deadline = time.monotonic() + wait
    while True:
        try:
            path.unlink(missing_ok=True)
            return
        except PermissionError:
            if time.monotonic() > deadline:
                raise
            time.sleep(0.2)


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
    if _state["shown"] is not None and _state["shown"].poll() is None:
        _state["shown"].terminate()  # the window opened for teaching
    _state.update(process=None, shown=None, port=0, tabs={})


def _http(port: int, path: str, method: str = "GET") -> dict:
    request = urllib.request.Request(f"http://127.0.0.1:{port}{path}", method=method)
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.loads(response.read() or b"{}")


class Tab:
    """One page, driven over its DevTools websocket."""

    def __init__(self, socket_url: str) -> None:
        import websocket

        self.address = socket_url
        self.socket = websocket.create_connection(socket_url, timeout=30, suppress_origin=True)
        self.next = 0
        self.target = ""
        self.notes: list[str] = []
        self.used = time.monotonic()
        self.asked = ("", "")  # the element that brought up a confirm() box, and its question
        self.confirm = False  # how the next confirm() or prompt() dialog is answered

    def _post(self, method: str, **params) -> int:
        self.next += 1
        self.socket.send(json.dumps({"id": self.next, "method": method, "params": params}))
        return self.next

    def send(self, method: str, **params) -> dict:
        import websocket

        from . import stop as halt

        want = self._post(method, **params)
        self.socket.settimeout(0.25)
        deadline = time.monotonic() + 30
        while True:
            try:
                message = json.loads(self.socket.recv())
            except websocket.WebSocketTimeoutException:
                halt.check()  # the panic stop does not wait for a slow page
                if time.monotonic() > deadline:
                    raise TimeoutError("the page did not answer") from None
                continue
            if message.get("method") == "Page.javascriptDialogOpening":
                self._answer(message["params"])
            if message.get("id") == want:
                if "error" in message:
                    raise RuntimeError(message["error"].get("message", "DevTools error"))
                return message.get("result", {})

    def _answer(self, dialog: dict) -> None:
        """A page's alert, confirm or prompt blocks it until answered. Alerts and leave-page checks are
        accepted; confirm and prompt get Cancel unless the agent asked for OK (confirm true), and either way
        the planner is told what was asked."""
        kind, text = dialog.get("type", ""), dialog.get("message", "")[:200]
        accept = kind in ("alert", "beforeunload") or self.confirm
        if not accept:
            self.asked = (self.target, text)
        self._post("Page.handleJavaScriptDialog", accept=accept)
        self.notes.append(f" [the page showed a {kind} {text!r}; OCADE answered {'OK' if accept else 'Cancel'}"
                          + ("" if accept else "; to answer OK, repeat the action with confirm true") + "]")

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
            _pause()


def _pause() -> None:
    from . import stop as halt

    halt.sleep(0.05)


def _tab(role: str) -> Tab:
    with _lock:
        port = _start()
        tab = _state["tabs"].get(role)
        if tab is None:
            target = _http(port, "/json/new?about:blank", "PUT")
            tab = _state["tabs"][role] = Tab(target["webSocketDebuggerUrl"])
            tab.send("Page.enable")
        return tab


def visible_tab(url: str) -> Tab:
    """A normal, visible browser window for teaching, separate from the hidden one."""
    port = _launch("teach", headless=False)
    target = next(t for t in _http(port, "/json/list") if t["type"] == "page")
    tab = Tab(target["webSocketDebuggerUrl"])
    tab.send("Page.enable")
    _open(tab, url)
    return tab


def _element(tab: Tab, target: str, then: str, typing: bool = False):
    if not target.strip():
        raise ValueError("say which element: a CSS selector or the words on it")
    found = tab.run(f"(() => {{ const el = ({_FIND})({json.dumps(target)}, {json.dumps(typing)}); if (!el) return null; "
                    f"el.scrollIntoView({{block: 'center'}}); {then} }})()")
    if found is None:
        raise LookupError(f"nothing on the page matches {target!r}; use look to see what is there")
    return found


_NAGS = """
(() => {
  const seen = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const boxes = [...document.querySelectorAll('[role=dialog],[role=alertdialog],[aria-modal=true],dialog[open],div,section,aside')]
    .filter((el) => seen(el) && (el.matches('[role=dialog],[role=alertdialog],[aria-modal=true],dialog[open]')
      || (['fixed', 'sticky'].includes(getComputedStyle(el).position) && el.innerText.trim().length > 20)));
  window.__ocadeNags = boxes.slice(0, 5);
  return window.__ocadeNags.map((el) => ({ text: el.innerText.trim().slice(0, 300),
    dialog: el.matches('[role=dialog],[role=alertdialog],[aria-modal=true],dialog[open]'),
    title: (el.getAttribute('aria-label') || el.querySelector('h1,h2,h3')?.innerText || '').trim().slice(0, 80),
    buttons: [...el.querySelectorAll('button,[role=button],a')].filter(seen)
      .map((b) => (b.innerText || b.getAttribute('aria-label') || b.title || '').trim()).filter(Boolean).slice(0, 12) }));
})()
"""


def _clear_nags(tab: Tab) -> str:
    """Cookie banners, sign-up walls and newsletter boxes over the page: cleared by their most declining
    button when they are nuisances (see popups.choose); any other dialog is described for the planner."""
    from .popups import Popup, choose, note

    notes = []
    for i, box in enumerate(tab.run(_NAGS) or []):
        found = Popup(box.get("title") or box.get("text", "")[:60], box.get("text", ""), tuple(box.get("buttons") or ()))
        pressed = choose(found)
        if pressed is None and not box.get("dialog"):
            continue  # a sticky header or footer, not a pop-up
        notes.append(note(found, pressed))
        if pressed:
            tab.run(f"(() => {{ const b = [...window.__ocadeNags[{i}].querySelectorAll('button,[role=button],a')]"
                    f".find((x) => (x.innerText || x.getAttribute('aria-label') || x.title || '').trim() === {json.dumps(pressed)});"
                    " if (b) b.click(); })()")
    return "".join(notes)


def _open(tab: Tab, url: str, **_) -> str:
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    tab.send("Page.navigate", url=url)
    tab.settle()
    return f"opened {tab.run('document.title')!r} at {tab.run('location.href')}"


def _look(tab: Tab, **_) -> str:
    return tab.run(_LOOK.replace("LIMIT", str(MAX_ITEMS)).replace("FACTS", _FACTS))[:MAX_TEXT]


def _click(tab: Tab, target: str = "", **_) -> str:
    name = _element(tab, target, "el.click(); return (el.innerText || el.value || el.tagName).trim().slice(0, 60);")
    time.sleep(0.05)
    tab.settle()
    return f"clicked {name!r}; now at {tab.run('location.href')}"


def _fill(tab: Tab, target: str = "", text: str = "", submit: bool = False, **_) -> str:
    setter = ("const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; "
              "if (el.isContentEditable) el.innerText = TEXT; "
              "else if (el.tagName === 'SELECT') { const want = TEXT.trim().toLowerCase(); const all = [...el.options]; "
              "const hit = all.find((o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want) || all.find((o) => o.text.toLowerCase().includes(want)); "
              "if (!hit) throw new Error('no choice named ' + TEXT + '; choices: ' + all.map((o) => o.text).join(', ')); el.value = hit.value; } "
              "else Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, TEXT); "
              "el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true})); "
              "if (SUBMIT) { if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(); } "
              "return el.name || el.id || el.tagName;").replace("TEXT", json.dumps(text)).replace("SUBMIT", json.dumps(submit))
    name = _element(tab, target, setter, typing=True)
    if submit:
        time.sleep(0.05)
        tab.settle()
    return f"filled {name!r} with {len(text)} characters" + (" and submitted" if submit else "")


def _read(tab: Tab, target: str = "", **_) -> str:
    if target:
        return str(_element(tab, target, _FACTS + "return el.innerText || (secret(el) ? '[hidden password]' : el.value) || '';"))[:MAX_TEXT]
    return str(tab.run("document.body ? document.body.innerText : ''"))[:MAX_TEXT]


def _back(tab: Tab, **_) -> str:
    tab.run("history.back()")
    time.sleep(0.05)
    tab.settle()
    return f"back at {tab.run('location.href')}"


def facts(action: str, target: str = "", **_) -> dict:
    """What the open page says about the element an action would touch: its label, site and whether it is a secret field."""
    from .tools import agent_role

    tab = _state["tabs"].get(agent_role() or "OCADE")
    if tab is None or action == "open":
        return {}
    try:
        found = _element(tab, target, _PEEK, typing=action == "fill") if action in ("click", "fill") and target.strip() else {}
        if found and tab.asked[0] == target and tab.asked[1]:  # OK on "Delete everything?" is judged by that question
            found["label"] = f"{found['label']} {tab.asked[1]}".strip()
        return {**found, "url": tab.run("location.href")}
    except (LookupError, RuntimeError):
        return {}


def text() -> str | None:
    """Every word on this agent's page, None when it cannot be read. What is typed in a field is not among them."""
    from . import stop as halt
    from .tools import agent_role

    tab = _state["tabs"].get(agent_role() or "OCADE")
    try:
        return str(tab.run("document.body ? document.body.innerText : ''")) if tab else None
    except halt.Stopped:
        raise
    except Exception:  # health: allow BLE001 -- None says it: whoever asked must look again
        return None


def left_open() -> bool:
    """True while this agent's page from the last few minutes is still there."""
    from .tools import agent_role

    tab, process = _state["tabs"].get(agent_role() or "OCADE"), _state["process"]
    return tab is not None and process is not None and process.poll() is None and time.monotonic() - tab.used < FRESH


def controls() -> list[tuple[str, str]]:
    """(role, words) of every control on this agent's page, for finding one that moved or was renamed."""
    from .tools import agent_role

    tab = _state["tabs"].get(agent_role() or "OCADE")
    if tab is None:
        return []
    lines = tab.run(_LOOK.replace("LIMIT", str(MAX_ITEMS)).replace("FACTS", _FACTS)).split("\n")[1:]
    return [(kind, json.loads(name)) for kind, name in (line.split(" ", 1) for line in lines if " " in line)]


DO = {"open": _open, "look": _look, "click": _click, "fill": _fill, "read": _read, "back": _back}


def browser(action: str, url: str = "", target: str = "", text: str = "", submit: bool = False,
            confirm: bool = False) -> str:
    """open a URL, look at the page's controls, click or fill one by selector or visible words, read text,
    or go back, all in a hidden browser tab of this agent's own. Pop-ups are handled as they appear."""
    if action not in DO:
        raise ValueError(f"action must be one of {', '.join(ACTIONS)}")
    if action == "open" and not url:
        raise ValueError("open needs a url")
    from .tools import agent_role

    tab = _tab(agent_role() or "OCADE")
    tab.confirm, tab.notes, tab.target = confirm, [], target
    if action != "look":
        tab.used = time.monotonic()
    result = DO[action](tab, url=url, target=target, text=text, submit=submit)
    if action in ("open", "click", "fill", "back"):
        result += _clear_nags(tab)
    return result + "".join(tab.notes)
