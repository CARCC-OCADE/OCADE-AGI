"""A workbook open on screen in LibreOffice Calc, written through LibreOffice's own API (UNO).

When the person wants to watch, `office open` shows the workbook in LibreOffice. From then on every agent writes
into that open document through the API (no mouse, no keyboard), and each write reports the exact screen spot
of the cell it filled, read from LibreOffice's accessibility tree, so that agent's coloured cursor lands on it.
Several agents can fill one sheet at once: writes to one document take turns on a lock, a few milliseconds each."""

from __future__ import annotations

import importlib.util
import shutil
import subprocess
import threading
import time
from pathlib import Path

PORT = 2002
CONNECT = f"socket,host=127.0.0.1,port={PORT};urp;"
START_LIMIT = 30.0
_lock = threading.RLock()
_state: dict = {"desktop": None}


def available() -> bool:
    return importlib.util.find_spec("uno") is not None and bool(shutil.which("soffice") or shutil.which("libreoffice"))


def _listening() -> bool:
    """A quick look for OCADE's LibreOffice socket, so a call never waits when LibreOffice is not open."""
    import socket

    with socket.socket() as probe:
        probe.settimeout(0.2)
        return probe.connect_ex(("127.0.0.1", PORT)) == 0


def _desktop(start: bool = False):
    """The running LibreOffice, reached over its UNO socket; started with that socket when `start` is set."""
    import uno

    if _state["desktop"] is not None:
        try:
            _state["desktop"].getComponents()
            return _state["desktop"]
        except Exception:  # health: allow BLE001 -- LibreOffice was closed: reconnect below
            _state["desktop"] = None
    if not start and not _listening():
        raise RuntimeError("LibreOffice is not open for OCADE; open the workbook with office open first")
    local = uno.getComponentContext()
    resolver = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
    deadline = time.monotonic() + (START_LIMIT if start else 0.5)
    while True:
        try:
            remote = resolver.resolve(f"uno:{CONNECT}StarOffice.ComponentContext")
            break
        except Exception:  # health: allow BLE001 -- not listening yet
            if time.monotonic() > deadline:
                raise RuntimeError("LibreOffice is not open for OCADE; open the workbook with office open first") from None
            time.sleep(0.3)
    _state["desktop"] = remote.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", remote)
    return _state["desktop"]


def open_document(path: Path) -> object:
    """Shows the workbook in LibreOffice Calc, starting LibreOffice with OCADE's API socket if needed."""
    with _lock:
        found = find(path)
        if found is not None:
            return found
        program = shutil.which("soffice") or shutil.which("libreoffice")
        subprocess.Popen([program, "--norestore", "--nologo", f"--accept={CONNECT}", str(path)],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        _desktop(start=True)
        deadline = time.monotonic() + START_LIMIT
        while (found := find(path)) is None:
            if time.monotonic() > deadline:
                raise RuntimeError(f"LibreOffice did not open {path.name}")
            time.sleep(0.3)
        return found


def find(path: Path):
    """The open document for this file, or None when it is not open in LibreOffice."""
    if not available():
        return None
    try:
        desktop = _desktop()
    except RuntimeError:
        return None
    url = path.resolve().as_uri()
    for component in desktop.getComponents():
        if getattr(component, "URL", "") == url:
            return component
    return None


def _sheet_view(doc):
    """The accessible spreadsheet grid of the document's window, which knows each visible cell's screen spot."""
    context = doc.getCurrentController().getFrame().getComponentWindow().getAccessibleContext()
    queue = [context]
    while queue:
        node = queue.pop(0)
        if node.getImplementationName() == "ScAccessibleSpreadsheet":
            return node
        if node.getAccessibleChildCount() < 200:
            queue += [node.getAccessibleChild(i).getAccessibleContext() for i in range(node.getAccessibleChildCount())]
    return None


def window_id(doc) -> int:
    """The document window's native handle (X11 window or HWND), so its cursors show only over this window."""
    import platform

    import uno

    kind = {"Windows": 1, "Darwin": 3}.get(platform.system(), 6)  # com.sun.star.lang.SystemDependent
    handle = doc.getCurrentController().getFrame().getContainerWindow().getWindowHandle(uno.ByteSequence(bytes(16)), kind)
    return int(getattr(handle, "WindowHandle", handle) or 0)


def cell_spot(doc, row: int, column: int) -> tuple[int, int, int] | None:
    """The screen centre of a cell (0-based) and the window it is in, when the cell is in view."""
    try:
        grid = _sheet_view(doc)
        cell = grid.getAccessibleCellAt(row, column).getAccessibleContext()
        at, size = cell.getLocationOnScreen(), cell.getSize()
        return at.X + size.Width // 2, at.Y + size.Height // 2, window_id(doc)
    except Exception:  # health: allow BLE001 -- off screen or no accessibility: the cursor waits in the strip
        return None


def sheet_of(doc, name: str):
    sheets = doc.getSheets()
    if not name:
        return doc.getCurrentController().getActiveSheet()
    if not sheets.hasByName(name):
        sheets.insertNewByName(name, sheets.getCount())
    return sheets.getByName(name)


def write(doc, sheet: str, top: int, left: int, rows: list[list]) -> tuple[int, int, int] | None:
    """Writes rows from (top, left), 0-based, saves, and returns the screen spot of the last cell written."""
    with _lock:
        page = sheet_of(doc, sheet)
        for r, row in enumerate(rows):
            for c, value in enumerate(row):
                cell = page.getCellByPosition(left + c, top + r)
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    cell.setValue(value)
                else:
                    cell.setString("" if value is None else str(value))
        doc.store()
        return cell_spot(doc, top + len(rows) - 1, left + max(len(r) for r in rows) - 1)


def read(doc, sheet: str, top: int, left: int, bottom: int, right: int) -> tuple[list[list], tuple[int, int, int] | None]:
    """The range's values, and the screen spot of its last cell (where a checking agent's cursor goes)."""
    with _lock:
        page = sheet_of(doc, sheet)
        values = [[_value(page.getCellByPosition(c, r)) for c in range(left, right + 1)] for r in range(top, bottom + 1)]
        return values, cell_spot(doc, bottom, right)


def _value(cell):
    from com.sun.star.table.CellContentType import TEXT

    return cell.getString() if cell.getType() == TEXT else (cell.getValue() if cell.getString() else None)


def style(doc, sheet: str, top: int, left: int, bottom: int, right: int, bold: bool, fill: str, width: float,
          number_format: str, colour: str) -> tuple[int, int, int] | None:
    """Formats a range in the open document and returns the screen spot of its first cell."""
    with _lock:
        page = sheet_of(doc, sheet)
        cells = page.getCellRangeByPosition(left, top, right, bottom)
        if bold:
            cells.CharWeight = 150.0  # com.sun.star.awt.FontWeight.BOLD
        if fill:
            cells.CellBackColor = int(fill.lstrip("#"), 16)
        if colour:
            cells.CharColor = int(colour.lstrip("#"), 16)
        if number_format:
            formats = doc.getNumberFormats()
            from com.sun.star.lang import Locale

            key = formats.queryKey(number_format, Locale(), False)
            cells.NumberFormat = key if key != -1 else formats.addNew(number_format, Locale())
        if width:
            columns = page.getColumns()
            for c in range(left, right + 1):
                columns.getByIndex(c).Width = int(width * 190)  # about one character in 1/100 mm
        doc.store()
        return cell_spot(doc, top, left)
