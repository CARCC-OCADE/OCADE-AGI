"""Bulk reads of a Windows app's controls. One cached UI Automation request brings every property of every visible
control back in a single trip to the app; asking control by control costs a trip per property (hundreds per window)."""

from __future__ import annotations

import _ctypes
import threading
from dataclasses import dataclass
from typing import Any

# UI Automation property, pattern and scope numbers (UIAutomationClient.h).
RECT, TYPE, NAME, FOCUS, ENABLED, AUTO_ID, CLASS = 30001, 30003, 30005, 30008, 30010, 30011, 30012
PASSWORD, HWND, OFFSCREEN, VALUE, TOGGLE, IS_CONTROL = 30019, 30020, 30022, 30045, 30086, 30016
CACHED = (RECT, TYPE, NAME, FOCUS, ENABLED, AUTO_ID, CLASS, PASSWORD, HWND, OFFSCREEN, VALUE, TOGGLE)
ELEMENT = 1
KINDS = {50000: "Button", 50001: "Calendar", 50002: "CheckBox", 50003: "ComboBox", 50004: "Edit", 50005: "Hyperlink", 50006: "Image", 50007: "ListItem",
         50008: "List", 50009: "Menu", 50010: "MenuBar", 50011: "MenuItem", 50012: "ProgressBar", 50013: "RadioButton", 50014: "ScrollBar", 50015: "Slider",
         50016: "Spinner", 50017: "StatusBar", 50018: "Tab", 50019: "TabItem", 50020: "Text", 50021: "ToolBar", 50022: "ToolTip", 50023: "Tree", 50024: "TreeItem",
         50025: "Custom", 50026: "Group", 50027: "Thumb", 50028: "DataGrid", 50029: "DataItem", 50030: "Document", 50031: "SplitButton", 50032: "Window",
         50033: "Pane", 50034: "Header", 50035: "HeaderItem", 50036: "Table", 50037: "TitleBar", 50038: "Separator"}


# What a control or app that has just closed, hangs or was never there raises.
GONE = (OSError, ValueError, getattr(_ctypes, "COMError", OSError))
CONNECT_MS, ANSWER_MS = 1000, 5000  # a frozen app may not freeze OCADE: Windows itself would wait 20 seconds a call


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
        client = comtypes.client.CreateObject("{e22ad333-b25f-460c-83d0-0581107395c9}", interface=core.IUIAutomation2)
        client.ConnectionTimeout, client.TransactionTimeout = CONNECT_MS, ANSWER_MS
        request = client.CreateCacheRequest()
        for prop in CACHED:
            request.AddProperty(prop)
        single = request.Clone()
        single.TreeScope = ELEMENT
        every = client.CreatePropertyCondition(IS_CONTROL, True)
        shown = client.CreateAndCondition(client.CreatePropertyCondition(OFFSCREEN, False), every)
        _local.client, _local.request, _local.single, _local.shown, _local.every = client, request, single, shown, every
    return _local.client


def _node(element) -> Node:
    r = element.CachedBoundingRectangle
    secret = bool(element.CachedIsPassword)
    value = "" if secret else element.GetCachedPropertyValue(VALUE)
    return Node(KINDS.get(element.CachedControlType, "Custom"), (element.CachedName or "").strip(), (r.left, r.top, r.right, r.bottom),
                str(value or "")[:200], element.CachedAutomationId or "", element.CachedClassName or "", secret, bool(element.CachedIsEnabled),
                bool(element.CachedHasKeyboardFocus), element.GetCachedPropertyValue(TOGGLE) == 1, int(element.CachedNativeWindowHandle or 0), element)


def children(hwnd: int, hidden: bool = False) -> list[Node]:
    """Every visible control under a window, in one request. `hidden` adds those scrolled away or off every monitor."""
    client = _client()
    try:
        found = client.ElementFromHandle(hwnd).FindAllBuildCache(4, _local.every if hidden else _local.shown, _local.request)
        return [_node(found.GetElement(i)) for i in range(found.Length)]
    except GONE as error:
        raise TimeoutError("that window closed or its app is not answering right now") from error


def named(hwnd: int, name: str, kind: str = "") -> Node | None:
    """The first visible control with exactly this name (capitals do not matter), without fetching all the others."""
    client = _client()
    wanted = client.CreateAndCondition(_local.shown, client.CreatePropertyConditionEx(NAME, name.strip(), 1))  # 1: ignore case
    number = next((n for n, k in KINDS.items() if k.lower() == kind.lower()), None)
    if number:
        wanted = client.CreateAndCondition(wanted, client.CreatePropertyCondition(TYPE, number))
    try:
        return _node(client.ElementFromHandle(hwnd).FindFirstBuildCache(4, wanted, _local.request))
    except GONE:  # none
        return None


def focused() -> Node | None:
    try:
        client = _client()
        return _node(client.GetFocusedElementBuildCache(_local.single))
    except GONE:  # nothing has the keyboard focus
        return None


def at(x: int, y: int) -> Node | None:
    """The control at a point on the screen."""
    from ctypes import wintypes

    try:
        client = _client()
        return _node(client.ElementFromPointBuildCache(wintypes.POINT(x, y), _local.single))
    except GONE:
        return None


def reread(node: Node) -> Node:
    """The same control with what it holds now."""
    _client()
    return _node(node.element.BuildUpdatedCache(_local.single))
