"""What is on screen, as a numbered list of controls the planner can click by index.

Windows reads the accessibility tree through UI Automation: a few milliseconds, exact positions and the
focused field, so the planner never types into the wrong box. Elsewhere read() says so and the planner
falls back to screenshots."""

from __future__ import annotations

import importlib.util
import platform
import threading
from contextlib import contextmanager
from dataclasses import dataclass

from . import stop, uia
from .popups import Popup, choose, note

SYSTEM = platform.system()
MAX_ITEMS = 160
MAX_DEPTH = 14
# Containers whose names add noise; their children are listed instead.
SKIP = {"Pane", "Group", "Custom", "Window", "TitleBar", "ScrollBar", "Thumb"}


@dataclass(frozen=True)
class Item:
    index: int
    kind: str
    name: str
    x: int
    y: int
    value: str = ""
    secret: bool = False
    auto_id: str = ""

    def line(self) -> str:
        value = " (the person types here: password)" if self.secret else f" = {self.value!r}" if self.value else ""
        return f"[{self.index}] {self.kind} {self.name!r}{value} @({self.x},{self.y})"


_last: list[Item] = []


_ready = threading.local()


@contextmanager
def _uia():
    """UI Automation in this thread. Windows sets it up once per thread; tearing it down after every call would
    throw the cached client away and cost more than the read itself."""
    import uiautomation as auto

    if not getattr(_ready, "done", False):
        auto.InitializeUIAutomationInCurrentThread()
        _ready.done = True
    yield auto


def real_pixels() -> None:
    """Windows then gives and takes true screen positions on every monitor, whatever its scaling. Without this a program
    sees one made-up scale, and clicks land beside buttons at 125% or on a second monitor. Runs before any window opens."""
    if SYSTEM != "Windows":
        return
    import ctypes

    if not ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):  # per monitor, version 2
        ctypes.windll.shcore.SetProcessDpiAwareness(2)


def available() -> bool:
    return SYSTEM == "Windows" and importlib.util.find_spec("uiautomation") is not None


def last_items() -> list[Item]:
    return list(_last)


def foreground() -> int:
    """The window handle in front; 0 when there is none."""
    import ctypes

    return int(ctypes.windll.user32.GetForegroundWindow() or 0)


def _title(hwnd: int) -> str:
    """Asked of Windows, not of the app: it answers even while the app is closing or frozen.
    GetWindowText would wait forever for a frozen window of our own."""
    import ctypes

    text = ctypes.create_unicode_buffer(512)
    ctypes.windll.user32.InternalGetWindowText(hwnd, text, 512)
    return text.value


def _elevated(hwnd: int) -> bool:
    """True when a window belongs to a program running as administrator, which Windows keeps OCADE out of."""
    import ctypes
    from ctypes import wintypes

    pid = wintypes.DWORD()
    ctypes.windll.user32.GetWindowThreadProcessId(wintypes.HWND(hwnd), ctypes.byref(pid))
    handle = ctypes.windll.kernel32.OpenProcess(0x0400, False, pid.value)  # PROCESS_QUERY_INFORMATION is refused across that line
    if handle:
        ctypes.windll.kernel32.CloseHandle(handle)
        return False
    return ctypes.windll.kernel32.GetLastError() == 5 and not ctypes.windll.shell32.IsUserAnAdmin()


ADMIN_NOTE = ("This window runs as administrator. Windows does not let OCADE read or use it, and OCADE will not try to get around that. "
              "Ask the person to do this step with hand_over, or use another way.")


def read(window: str = "") -> str:
    """A window's title, the focused control and its clickable controls, numbered. The foreground window by default."""
    if not available():
        return "read_screen is not available on this computer; take a screenshot instead."
    with _uia():
        hwnd = find_window(window) if window else foreground()
        if not hwnd:
            return "No window is open in front."
        if _elevated(hwnd):
            return ADMIN_NOTE
        focused = uia.focused()
        items: list[Item] = []
        for node in uia.children(hwnd):
            if len(items) >= MAX_ITEMS:
                break
            left, up, right, down = node.rect
            if node.kind in SKIP or right <= left or down <= up or not (node.name or node.value or node.secret):
                continue
            shown = node.value if node.kind in ("Edit", "ComboBox", "Document") else ""
            items.append(Item(len(items), node.kind, node.name[:80], *node.centre, shown[:80], node.secret, node.auto_id))
        _last[:] = items
        head = [f"Window: {_title(hwnd)!r}"]
        if focused:
            head.append(f"Focused: {focused.kind} {focused.name!r} {'' if focused.secret else focused.value[:80]!r}")
        return "\n".join(head + [item.line() for item in items])


def secret_boxes() -> list[tuple[int, int, int, int]]:
    """Where password fields are on screen, to black them out of a picture."""
    if not available():
        return []
    with _uia():
        hwnd = foreground()
        return [n.rect for n in uia.children(hwnd) if n.secret] if hwnd else []


def find_window(title: str) -> int:
    """The visible top-level window whose title contains this text; 0 when there is none."""
    import ctypes
    from ctypes import wintypes

    wanted, found = title.strip().lower(), []
    user32 = ctypes.windll.user32

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _param):
        text = _title(hwnd) if user32.IsWindowVisible(hwnd) else ""
        if text and wanted in text.lower():
            found.append(int(hwnd or 0))
        return True

    user32.EnumWindows(each, 0)
    return found[0] if found else 0


def where() -> tuple[str, str]:
    """(foreground window title, focused control), for the check before each step. Empty off Windows."""
    if not available():
        return "", ""
    with _uia():
        hwnd = foreground()
        focused = uia.focused()
        return (_title(hwnd) if hwnd else ""), (f"{focused.kind} {focused.name}" if focused else "")


def focus() -> str:
    """One line: the foreground window and focused field. Sent after every action, so the planner sees where typing goes."""
    if not available():
        return ""
    title, field = where()
    return (f"window {title!r}" if title else "no window") + (f"; focus {field!r}" if field else "")


def bring_front(hwnd: int) -> bool:
    """Brings a window to the front, as the task asked. Windows refuses a program that is not in front itself, so for that
    moment OCADE shares the front window's input."""
    import ctypes

    user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
    if user32.IsIconic(ctypes.c_void_p(hwnd)):
        user32.ShowWindow(ctypes.c_void_p(hwnd), 9)  # restore
    ours, theirs = kernel32.GetCurrentThreadId(), user32.GetWindowThreadProcessId(ctypes.c_void_p(foreground()), None)
    joined = theirs not in (0, ours) and user32.AttachThreadInput(ours, theirs, True)
    try:
        user32.BringWindowToTop(ctypes.c_void_p(hwnd))
        user32.SetForegroundWindow(ctypes.c_void_p(hwnd))
    finally:
        if joined:
            user32.AttachThreadInput(ours, theirs, False)
    for _ in range(50):
        if foreground() == hwnd:
            return True
        stop.sleep(0.01)
    return False


def controls(window: str = "") -> list[tuple[str, str]]:
    """(role, name) of every control in a window, for finding one that moved or was renamed."""
    if not available():
        return []
    with _uia():
        hwnd = find_window(window) if window else foreground()
        return [(n.kind, n.name) for n in uia.children(hwnd, hidden=True) if n.name and n.kind not in SKIP] if hwnd else []


def facts(name: str, kind: str = "", window: str = "", index: int | None = None, x: int | None = None, y: int | None = None) -> dict:
    """What the app itself calls the control an action would touch: its label, window and whether it is a password field."""
    if not available():
        return {}
    title, field = where()
    if index is not None or x is not None:
        item = next((i for i in _last if (i.index == index if index is not None else abs(i.x - x) < 12 and abs(i.y - (y or 0)) < 12)), None)
        spot = (item.x, item.y) if item else (int(x or 0), int(y or 0))
        with _uia():
            node = uia.at(*spot)  # what is there now: the window may have changed since it was read
        now = node.name if node and node.kind not in SKIP | {"Document"} else ""
        label = " ".join(dict.fromkeys(n for n in (item.name if item else "", now) if n))
        return {"window": title, "focused": field, **({"label": label, "secret": bool(item and item.secret or node and node.secret)} if label or item else {})}
    if not name:
        return {"window": title, "focused": field}
    with _uia():
        hwnd = find_window(window) if window else foreground()
        node = _find(hwnd, name, kind) if hwnd else None
        return {"window": _title(hwnd) if hwnd else title, "focused": field, **({"label": node.name, "secret": node.secret, "role": node.kind} if node else {})}


def point(index: int) -> tuple[int, int]:
    """The centre of a control from the last read_screen."""
    for item in _last:
        if item.index == index:
            return item.x, item.y
    raise LookupError(f"no element {index}; call read_screen again")


def match(nodes, name: str, kind: str = ""):
    """The first control whose name equals `name` (case-insensitive), else the first that contains it."""
    wanted, partial = name.strip().lower(), None
    for node in nodes:
        if kind and node.kind.lower() != kind.lower():
            continue
        label = node.name.strip().lower()
        if label == wanted:
            return node
        if partial is None and wanted and wanted in label:
            partial = node
    return partial


def _find(hwnd: int, name: str, kind: str):
    """A control by name: what the person can see first, then what is scrolled away or off the screen."""
    return uia.named(hwnd, name, kind) or match(uia.children(hwnd), name, kind) or match(uia.children(hwnd, hidden=True), name, kind)


def _walk(window):
    import uiautomation as auto

    return auto.WalkControl(window, maxDepth=MAX_DEPTH)


# action -> (UI Automation pattern getter, pattern method)
PATTERNS = {"click": ("GetInvokePattern", "Invoke"), "toggle": ("GetTogglePattern", "Toggle"),
            "expand": ("GetExpandCollapsePattern", "Expand"), "select": ("GetSelectionItemPattern", "Select")}
ACTIONS = ("set", *PATTERNS)
WM_COMMAND, LB_SETCURSEL, LB_FINDSTRINGEXACT, LBN_SELCHANGE = 0x0111, 0x0186, 0x01A2, 1
UIA_TIMEOUT = -2146233083  # 0x80131505
# Window messages for controls without a UI Automation pattern (older Win32 apps): still no mouse or focus.
WM_SETTEXT, BM_CLICK, EM_SETSEL, EM_REPLACESEL = 0x000C, 0x00F5, 0x00B1, 0x00C2
_target = threading.local()


def target() -> tuple[int, int] | None:
    """The centre of the control the last invoke on this thread acted on, then forgets it. The agent's
    coloured cursor glides there, so the person sees where each agent works while their own pointer stays put."""
    point, _target.point = getattr(_target, "point", None), None
    return point


def target_window() -> int:
    """The top-level window (HWND) of the control the last invoke acted on: its cursor shows only over it."""
    window, _target.window = getattr(_target, "window", 0), 0
    return window


def _send(control, message: int, text: str = "") -> bool:
    handle = getattr(control, "NativeWindowHandle", 0)
    if not handle:
        return False
    import ctypes

    if message == WM_SETTEXT:
        return bool(ctypes.windll.user32.SendMessageTimeoutW(handle, message, 0, ctypes.c_wchar_p(text), 2, 3000, None))
    return bool(ctypes.windll.user32.PostMessageW(handle, message, 0, 0))  # not sent: a button that opens a dialog would hold OCADE until it closes


def _write(control, pattern, value: str) -> bool:
    """Replaces the text of an ordinary Windows text box by messages, which the person can undo with Ctrl+Z. UI Automation's
    own way brings the app to the front there, so the person's next keys would land in it. False: not such a box."""
    if "EDIT" not in str(getattr(control, "ClassName", "")).upper() or not control.NativeWindowHandle or pattern.IsReadOnly:
        return False
    import ctypes

    def tell(message: int, w: int, text) -> bool:
        return bool(ctypes.windll.user32.SendMessageTimeoutW(control.NativeWindowHandle, message, w, text, 2, 3000, None))  # 2: not to a frozen app

    lines = value.replace("\r\n", "\n").replace("\n", "\r\n")
    return tell(EM_SETSEL, 0, ctypes.c_void_p(-1)) and tell(EM_REPLACESEL, 1, ctypes.c_wchar_p(lines))


def _push(control, action: str, label: str) -> bool:
    """Presses an ordinary Windows button or tick box by its own message. UI Automation's way brings the app to the front
    for a moment there. False: not such a control."""
    if action not in ("click", "toggle") or "BUTTON" not in str(getattr(control, "ClassName", "")).upper() or not getattr(control, "NativeWindowHandle", 0):
        return False
    ticks = _pattern(control, "GetTogglePattern") if action == "toggle" else None
    before = ticks.ToggleState if ticks else None
    if not _send(control, BM_CLICK):
        return False
    for _ in range(50 if ticks else 0):
        if ticks.ToggleState != before:
            return True
        stop.sleep(0.01)
    if ticks:
        raise RuntimeError(f"{label} did not change; read_screen to see its state")
    return True


def _choose(control, action: str) -> bool:
    """Picks an entry of an ordinary Windows list by messages, for the same reason. False: not such a list."""
    box = control.GetParentControl() if action == "select" and hasattr(control, "GetParentControl") else None
    if box is None or "LISTBOX" not in str(getattr(box, "ClassName", "")).upper() or not box.NativeWindowHandle:
        return False
    import ctypes

    user32, handle, answer = ctypes.windll.user32, box.NativeWindowHandle, ctypes.c_ssize_t(-1)
    user32.GetParent.restype = ctypes.c_void_p

    def tell(to, message: int, w: int, extra) -> int:
        answer.value = -1
        user32.SendMessageTimeoutW(ctypes.c_void_p(to), message, ctypes.c_size_t(w), extra, 2, 3000, ctypes.byref(answer))
        return answer.value

    at = tell(handle, LB_FINDSTRINGEXACT, -1 & 0xFFFFFFFF, ctypes.c_wchar_p(control.Name))
    if at < 0 or tell(handle, LB_SETCURSEL, at, None) != at:
        return False
    tell(user32.GetParent(ctypes.c_void_p(handle)), WM_COMMAND, LBN_SELCHANGE << 16 | user32.GetDlgCtrlID(ctypes.c_void_p(handle)) & 0xFFFF, ctypes.c_void_p(handle))  # the app hears of it
    return True


def _pattern(control, getter: str):
    """None also where the package gives this kind of control no such method (a button has no value to set)."""
    get = getattr(control, getter, None)
    return get() if get else None


def _press(control, action: str, value: str, label: str) -> str:
    """Runs one action on a found control: its UI Automation pattern first, a window message second."""
    if action == "set":
        pattern = _pattern(control, "GetValuePattern")
        if pattern is not None:
            if not _write(control, pattern, value):
                pattern.SetValue(value, waitTime=0)
            saved = str(pattern.Value)
            if saved.replace("\r\n", "\n").strip() != value.replace("\r\n", "\n").strip():
                raise RuntimeError(f"{label} did not keep the text; it now holds {saved[:60]!r}")
        elif not _send(control, WM_SETTEXT, value):
            raise LookupError(f"{label} takes no text; use click with its index and type_text instead")
        return f"set {label} to {value[:40]!r}"
    if _push(control, action, label) or _choose(control, action):
        return f"{action} {label}"
    getter, method = PATTERNS[action]
    pattern = _pattern(control, getter)
    if pattern is not None:
        try:
            getattr(pattern, method)(waitTime=0)  # the package's default sleeps half a second after every action
        except uia.GONE as slow:
            # The press arrived, but the app is still busy with it: a long save, or a window it opened and waits for.
            if getattr(slow, "hresult", 0) != UIA_TIMEOUT:
                raise
            return f"{action} {label}; the app has not answered yet, so read_screen before going on"
    elif not (action == "click" and _send(control, BM_CLICK)):
        raise LookupError(f"{label} cannot {action}; use click with its index instead")
    return f"{action} {label}"


def _act(control, action: str, value: str) -> str:
    rect = control.BoundingRectangle
    if rect.width() > 0 and rect.height() > 0:
        _target.point = (rect.xcenter(), rect.ycenter())
        try:
            _target.window = control.GetTopLevelControl().NativeWindowHandle
        except Exception:  # health: allow BLE001 -- no top-level window known: the cursor stays hidden
            _target.window = 0
    return _press(control, action, value, f"{control.ControlTypeName.removesuffix('Control')} {control.Name!r}")


def invoke(name: str, action: str = "click", value: str = "", kind: str = "", window: str = "") -> str:
    """Acts on a control by its name through UI Automation patterns, without moving the mouse or taking focus:
    click presses a button or menu item, set writes a field's value, toggle flips a checkbox, expand opens a
    menu or tree item, select picks a list item. A few milliseconds per action."""
    if not available():
        raise RuntimeError("invoke needs Windows UI Automation; use click and type_text instead")
    if action not in ACTIONS:
        raise ValueError(f"action must be one of {', '.join(ACTIONS)}")
    with _uia() as auto:
        hwnd = find_window(window) if window else foreground()
        if not hwnd:
            raise LookupError(f"no window titled like {window!r}")
        if _elevated(hwnd):
            raise PermissionError(ADMIN_NOTE)
        node = _find(hwnd, name, kind)
        if node is None:
            raise LookupError(f"no control named like {name!r}; call read_screen to see the names")
        if node.secret and action == "set":
            raise PermissionError("this is a password field: call hand_over so the person types it")
        if not node.enabled:
            raise RuntimeError(f"{node.kind} {node.name!r} is switched off in the app right now")
        left, up, right, down = node.rect
        if right > left and down > up:
            _target.point, _target.window = node.centre, hwnd
        control = auto.Control.CreateControlFromElement(node.element)
        front = foreground()
        done = _press(control, action, value, f"{node.kind} {node.name!r}")
        if front not in (0, hwnd) and foreground() == hwnd:  # some apps come forward when used; the person's window goes back
            import ctypes

            ctypes.windll.user32.SetForegroundWindow(front)
        return done


def _dialogs(window) -> list:
    """The foreground window if it is a dialog, and any dialog windows directly inside it."""
    found = []
    for control in [window, *[c for c in window.GetChildren() if c.ControlTypeName == "WindowControl"]]:
        pattern = control.GetWindowPattern() if control.ControlTypeName == "WindowControl" else None
        if control.ClassName == "#32770" or (pattern is not None and pattern.IsModal):
            found.append(control)
    return found


def _popup_of(control) -> tuple[Popup, dict]:
    texts, buttons = [], {}
    for child, _depth in _walk(control):
        name = (child.Name or "").strip()
        if not name:
            continue
        if child.ControlTypeName == "ButtonControl":
            buttons.setdefault(name, child)
        elif child.ControlTypeName == "TextControl" and len(texts) < 6:
            texts.append(name)
    return Popup((control.Name or "").strip(), " ".join(texts)[:400], tuple(buttons)), buttons


def clear_popups(limit: int = 3) -> str:
    """Looks for dialogs in front after an action. Nuisances (update offers, tips, sign-in nags) are cleared by
    their most declining button, through UI Automation, without the mouse; any other dialog is described so the
    planner decides. Returns the notes to add to the action's result ("" when nothing popped up)."""
    if not available():
        return ""
    notes = []
    with _uia() as auto:
        for _ in range(limit):
            top = auto.GetForegroundControl()
            dialogs = _dialogs(top) if top else []
            if not dialogs:
                break
            found, buttons = _popup_of(dialogs[0])
            pressed = choose(found)
            notes.append(note(found, pressed))
            if pressed is None:
                break
            _act(buttons[pressed], "click", "")
    return "".join(notes)


def open_windows(run=None) -> list[str]:
    """Titles of the visible top-level windows, for the web app's @ menu. Empty where they cannot be listed."""
    titles: list[str] = []
    try:
        if SYSTEM == "Windows" and importlib.util.find_spec("uiautomation"):
            import uiautomation as auto

            titles = [w.Name for w in auto.GetRootControl().GetChildren() if w.Name and not w.IsOffscreen]
        elif SYSTEM == "Linux":
            import shutil
            import subprocess

            if shutil.which("wmctrl"):
                out = (run or subprocess.run)(["wmctrl", "-l"], capture_output=True, text=True, timeout=5).stdout
                titles = [line.split(None, 3)[3] for line in out.splitlines() if len(line.split(None, 3)) == 4]
    except Exception:
        return []
    skip = {"Program Manager", "Taskbar", "OCADE Companion", "Desktop"}
    return list(dict.fromkeys(t.strip()[:80] for t in titles if t.strip() and t.strip() not in skip))[:40]
