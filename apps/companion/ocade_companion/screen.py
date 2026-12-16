"""What is on screen, as a numbered list of controls the planner can click by index.

Windows reads the accessibility tree through UI Automation: a few milliseconds, exact positions and the
focused field, so the planner never types into the wrong box. Elsewhere read() says so and the planner
falls back to screenshots."""

from __future__ import annotations

import importlib.util
import platform
from contextlib import contextmanager
from dataclasses import dataclass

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
        label = f"{control.ControlTypeName.removesuffix('Control')} {control.Name!r}"
        if action == "set":
            control.GetValuePattern().SetValue(value)
            return f"set {label} to {value[:40]!r}"
        getter, method = PATTERNS[action]
        pattern = getattr(control, getter)()
        if pattern is None:
            raise LookupError(f"{label} cannot {action}; use click with its index instead")
        getattr(pattern, method)()
        return f"{action} {label}"
