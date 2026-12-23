"""Bulk reads of a Windows app's controls. One cached UI Automation request brings every property of every visible
control back in a single trip to the app; asking control by control costs a trip per property (hundreds per window)."""

from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Any

# UI Automation property, pattern and scope numbers (UIAutomationClient.h).
RECT, TYPE, NAME, FOCUS, ENABLED, AUTO_ID, CLASS = 30001, 30003, 30005, 30008, 30010, 30011, 30012
PASSWORD, HWND, OFFSCREEN, VALUE, TOGGLE, IS_CONTROL = 30019, 30020, 30022, 30045, 30086, 30016
CACHED = (RECT, TYPE, NAME, FOCUS, ENABLED, AUTO_ID, CLASS, PASSWORD, HWND, OFFSCREEN, VALUE, TOGGLE)
ELEMENT, SUBTREE = 1, 7
KINDS = {50000: "Button", 50001: "Calendar", 50002: "CheckBox", 50003: "ComboBox", 50004: "Edit", 50005: "Hyperlink", 50006: "Image", 50007: "ListItem",
         50008: "List", 50009: "Menu", 50010: "MenuBar", 50011: "MenuItem", 50012: "ProgressBar", 50013: "RadioButton", 50014: "ScrollBar", 50015: "Slider",
         50016: "Spinner", 50017: "StatusBar", 50018: "Tab", 50019: "TabItem", 50020: "Text", 50021: "ToolBar", 50022: "ToolTip", 50023: "Tree", 50024: "TreeItem",
         50025: "Custom", 50026: "Group", 50027: "Thumb", 50028: "DataGrid", 50029: "DataItem", 50030: "Document", 50031: "SplitButton", 50032: "Window",
         50033: "Pane", 50034: "Header", 50035: "HeaderItem", 50036: "Table", 50037: "TitleBar", 50038: "Separator"}


@dataclass(frozen=True)
class Node:
    kind: str
    name: str
    rect: tuple[int, int, int, int]
    value: str = ""
    auto_id: str = ""
    cls: str = ""
    secret: bool = False
    enabled: bool = True
    focused: bool = False
    toggled: bool = False
    hwnd: int = 0
    element: Any = None  # the live element, for acting on it without searching again

    @property
    def centre(self) -> tuple[int, int]:
        left, top, right, bottom = self.rect
        return (left + right) // 2, (top + bottom) // 2


_local = threading.local()


def _client():
    """This thread's UI Automation client and its cache request."""
    if not hasattr(_local, "client"):
        import comtypes.client

        core = comtypes.client.GetModule("UIAutomationCore.dll")
        client = comtypes.client.CreateObject("{ff48dba4-60ef-4201-aa87-54103eef594e}", interface=core.IUIAutomation)
        request = client.CreateCacheRequest()
        for prop in CACHED:
            request.AddProperty(prop)
        single = request.Clone()
        single.TreeScope = ELEMENT
        shown = client.CreateAndCondition(client.CreatePropertyCondition(OFFSCREEN, False), client.CreatePropertyCondition(IS_CONTROL, True))
        _local.client, _local.request, _local.single, _local.shown = client, request, single, shown
    return _local.client


def _node(element) -> Node:
    r = element.CachedBoundingRectangle
    secret = bool(element.CachedIsPassword)
    value = "" if secret else element.GetCachedPropertyValue(VALUE)
    return Node(KINDS.get(element.CachedControlType, "Custom"), (element.CachedName or "").strip(), (r.left, r.top, r.right, r.bottom),
                str(value or "")[:200], element.CachedAutomationId or "", element.CachedClassName or "", secret, bool(element.CachedIsEnabled),
                bool(element.CachedHasKeyboardFocus), element.GetCachedPropertyValue(TOGGLE) == 1, int(element.CachedNativeWindowHandle or 0), element)


def window(hwnd: int) -> Node:
    client = _client()
    return _node(client.ElementFromHandleBuildCache(hwnd, _local.single))


def children(hwnd: int) -> list[Node]:
    """Every visible control under a window, in one request."""
    client = _client()
    found = client.ElementFromHandle(hwnd).FindAllBuildCache(4, _local.shown, _local.request)
    return [_node(found.GetElement(i)) for i in range(found.Length)]


def focused() -> Node | None:
    try:
        client = _client()
        return _node(client.GetFocusedElementBuildCache(_local.single))
    except OSError:  # nothing has the keyboard focus
        return None


def at(x: int, y: int) -> Node | None:
    """The control at a point on the screen."""
    from ctypes import wintypes

    try:
        client = _client()
        return _node(client.ElementFromPointBuildCache(wintypes.POINT(x, y), _local.single))
    except OSError:
        return None


def reread(node: Node) -> Node:
    """The same control with what it holds now."""
    _client()
    return _node(node.element.BuildUpdatedCache(_local.single))
