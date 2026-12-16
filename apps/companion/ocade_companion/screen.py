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

from .popups import Popup, choose, note

SYSTEM = platform.system()
MAX_ITEMS = 160
MAX_DEPTH = 14
# Containers whose names add noise; their children are listed instead.
SKIP = {"PaneControl", "GroupControl", "CustomControl", "WindowControl", "TitleBarControl", "ScrollBarControl", "ThumbControl"}


@dataclass(frozen=True)
class Item:
    index: int
    kind: str
    name: str
    x: int
    y: int
    value: str = ""

    def line(self) -> str:
        value = f" = {self.value!r}" if self.value else ""
        return f"[{self.index}] {self.kind} {self.name!r}{value} @({self.x},{self.y})"


_last: list[Item] = []


@contextmanager
def _uia():
    import uiautomation as auto

    with auto.UIAutomationInitializerInThread():
        yield auto


def available() -> bool:
    return SYSTEM == "Windows" and importlib.util.find_spec("uiautomation") is not None


def _value(control) -> str:
    try:
        pattern = control.GetValuePattern()
        return str(pattern.Value)[:80] if pattern else ""
    except Exception:  # health: allow BLE001 -- many controls expose no value pattern
        return ""


def read() -> str:
    """The foreground window's title, the focused control and the clickable controls, numbered."""
    if not available():
        return "read_screen is not available on this computer; take a screenshot instead."
    with _uia() as auto:
        window = auto.GetForegroundControl()
        focused = auto.GetFocusedControl()
        items: list[Item] = []
        for control, _depth in auto.WalkControl(window, maxDepth=MAX_DEPTH):
            if len(items) >= MAX_ITEMS:
                break
            kind = control.ControlTypeName
            name = (control.Name or "").strip()
            if kind in SKIP or control.IsOffscreen:
                continue
            value = _value(control) if kind in ("EditControl", "ComboBoxControl") else ""
            if not name and not value:
                continue
            rect = control.BoundingRectangle
            if rect.width() <= 0 or rect.height() <= 0:
                continue
            items.append(Item(len(items), kind.removesuffix("Control"), name[:80], rect.xcenter(), rect.ycenter(), value))
        _last[:] = items
        head = [f"Window: {window.Name!r} ({window.ClassName})"]
        if focused:
            head.append(f"Focused: {focused.ControlTypeName.removesuffix('Control')} {focused.Name!r} {_value(focused)!r}")
        return "\n".join(head + [item.line() for item in items])


def focus() -> str:
    """One line: the foreground window and focused field. Sent after every action, so the planner sees where typing goes."""
    if not available():
        return ""
    with _uia() as auto:
        window = auto.GetForegroundControl()
        focused = auto.GetFocusedControl()
        where = f"window {window.Name!r}" if window else "no window"
        return f"{where}; focus {focused.ControlTypeName.removesuffix('Control')} {focused.Name!r}" if focused else where


def point(index: int) -> tuple[int, int]:
    """The centre of a control from the last read_screen."""
    for item in _last:
        if item.index == index:
            return item.x, item.y
    raise LookupError(f"no element {index}; call read_screen again")


def _match(window, name: str, kind: str):
    """The first visible control whose name equals `name` (case-insensitive), else the first that contains it."""
    wanted, partial = name.strip().lower(), None
    for control, _depth in _walk(window):
        if kind and control.ControlTypeName.removesuffix("Control").lower() != kind.lower():
            continue
        label = (control.Name or "").strip().lower()
        if label == wanted:
            return control
        if partial is None and wanted and wanted in label:
            partial = control
    return partial


def _walk(window):
    import uiautomation as auto

    return auto.WalkControl(window, maxDepth=MAX_DEPTH)


# action -> (UI Automation pattern getter, pattern method)
PATTERNS = {"click": ("GetInvokePattern", "Invoke"), "toggle": ("GetTogglePattern", "Toggle"),
            "expand": ("GetExpandCollapsePattern", "Expand"), "select": ("GetSelectionItemPattern", "Select")}
ACTIONS = ("set", *PATTERNS)
# Window messages for controls without a UI Automation pattern (older Win32 apps): still no mouse or focus.
WM_SETTEXT, BM_CLICK = 0x000C, 0x00F5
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

    ctypes.windll.user32.SendMessageW(handle, message, 0, ctypes.c_wchar_p(text) if text else 0)
    return True


def _act(control, action: str, value: str) -> str:
    """Runs one action on a found control: its UI Automation pattern first, a window message second."""
    rect = control.BoundingRectangle
    if rect.width() > 0 and rect.height() > 0:
        _target.point = (rect.xcenter(), rect.ycenter())
        try:
            _target.window = control.GetTopLevelControl().NativeWindowHandle
        except Exception:  # health: allow BLE001 -- no top-level window known: the cursor stays hidden
            _target.window = 0
    label = f"{control.ControlTypeName.removesuffix('Control')} {control.Name!r}"
    if action == "set":
        pattern = control.GetValuePattern()
        if pattern is not None:
            pattern.SetValue(value)
        elif not _send(control, WM_SETTEXT, value):
            raise LookupError(f"{label} takes no text; use click with its index and type_text instead")
        return f"set {label} to {value[:40]!r}"
    getter, method = PATTERNS[action]
    pattern = getattr(control, getter)()
    if pattern is not None:
        getattr(pattern, method)()
    elif not (action == "click" and _send(control, BM_CLICK)):
        raise LookupError(f"{label} cannot {action}; use click with its index instead")
    return f"{action} {label}"


def invoke(name: str, action: str = "click", value: str = "", kind: str = "", window: str = "") -> str:
    """Acts on a control by its name through UI Automation patterns, without moving the mouse or taking focus:
    click presses a button or menu item, set writes a field's value, toggle flips a checkbox, expand opens a
    menu or tree item, select picks a list item. A few milliseconds per action."""
    if not available():
        raise RuntimeError("invoke needs Windows UI Automation; use click and type_text instead")
    if action not in ACTIONS:
        raise ValueError(f"action must be one of {', '.join(ACTIONS)}")
    with _uia() as auto:
        root = auto.WindowControl(searchDepth=1, SubName=window) if window else auto.GetForegroundControl()
        if window and not root.Exists(0.5):
            raise LookupError(f"no window titled like {window!r}")
        control = _match(root, name, kind)
        if control is None:
            raise LookupError(f"no control named like {name!r}; call read_screen to see the names")
        return _act(control, action, value)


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
            dialogs = _dialogs(auto.GetForegroundControl())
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
