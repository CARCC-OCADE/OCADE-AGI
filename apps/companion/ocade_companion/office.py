"""Excel and Word through their own automation interface, never the mouse or keyboard.

- A workbook shown with `open` (LibreOffice Calc, see calc.py) is written live through LibreOffice's API, and each
  write reports the screen spot of its cell, so the agent's coloured cursor lands on the cell it filled.
- Otherwise on Windows, DispatchEx starts a separate, invisible Excel or Word (COM), so the person's own documents
  and windows are never touched.
- Otherwise, cells are read and written with openpyxl, which needs no app at all.
Several agents can work on one workbook at once (names, numbers, salaries, styling): each write takes a short lock
on that file and merges into it. Every path stays inside the OCADE workspace."""

from __future__ import annotations

import importlib.util
import platform
import re
import threading
from contextlib import contextmanager

from . import calc
from .tools import _cell as _number
from .tools import aim, inside

EXCEL = ("open", "set", "get", "format", "macro", "pdf")
WORD = ("read", "append", "replace", "pdf")
CELL = re.compile(r"^[A-Za-z]{1,3}[0-9]{1,7}(:[A-Za-z]{1,3}[0-9]{1,7})?$")
MAX_TEXT = 6000


def com_ready() -> bool:
    return platform.system() == "Windows" and importlib.util.find_spec("win32com") is not None


@contextmanager
def _app(name: str):
    """A hidden instance of Excel or Word, quit afterwards even when the action fails."""
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    try:
        try:
            app = win32com.client.DispatchEx(f"{name}.Application")
        except pythoncom.com_error as error:
            raise RuntimeError(f"Microsoft {name} is not installed on this computer") from error
        app.Visible = False
        app.DisplayAlerts = False if name == "Excel" else 0
        try:
            yield app
        finally:
            app.Quit()
    finally:
        pythoncom.CoUninitialize()


def _rows(values) -> list[list]:
    """One value, a row or rows, with numbers sent as text ("1200") stored as numbers."""
    if values is None:
        raise ValueError("set needs values: one value, a row, or rows")
    if not isinstance(values, list):
        values = [[values]]
    elif not any(isinstance(v, list) for v in values):
        values = [values]
    return [[_cell_value(v) for v in (row if isinstance(row, list) else [row])] for row in values]


def _cell_value(value):
    return _number(value) if isinstance(value, str) else value


def _cell(cell: str) -> str:
    if not CELL.match(cell or ""):
        raise ValueError("cell must look like A1 or A1:C4")
    return cell.upper()


_files: dict[str, threading.Lock] = {}
_files_guard = threading.Lock()


def _file_lock(target) -> threading.Lock:
    """One lock per workbook, so agents writing different columns of one file never overwrite each other."""
    with _files_guard:
        return _files.setdefault(str(target), threading.Lock())


def _bounds(cell: str) -> tuple[int, int, int, int]:
    """(top, left, bottom, right), 0-based, of A1 or A1:C4."""
    from openpyxl.utils.cell import range_boundaries

    left, top, right, bottom = range_boundaries(_cell(cell) if ":" in cell else f"{_cell(cell)}:{_cell(cell)}")
    return top - 1, left - 1, bottom - 1, right - 1


def _excel_file(path: str):
    return inside(path if path.lower().endswith((".xlsx", ".xlsm", ".xls")) else path + ".xlsx")


def _excel_com(action: str, path: str, sheet: str, cell: str, values, macro: str) -> str:
    target = _excel_file(path)
    with _app("Excel") as excel:
        book = excel.Workbooks.Open(str(target)) if target.exists() else excel.Workbooks.Add()
        try:
            page = book.Worksheets(sheet) if sheet else book.ActiveSheet
            if action == "set":
                rows = _rows(values)
                width = max(map(len, rows))
                start = page.Range(_cell(cell).split(":")[0])
                end = page.Cells(start.Row + len(rows) - 1, start.Column + width - 1)
                page.Range(start, end).Value = tuple(tuple(row + [None] * (width - len(row))) for row in rows)
                result = f"wrote {sum(map(len, rows))} cells from {cell.upper()}"
            elif action == "get":
                value = page.Range(_cell(cell)).Value
                result = str(value)[:MAX_TEXT]
            elif action == "macro":
                if not macro:
                    raise ValueError("macro needs the macro's name")
                result = f"ran macro {macro}: {excel.Run(macro)}"
            else:
                pdf = target.with_suffix(".pdf")
                book.ExportAsFixedFormat(0, str(pdf))
                return f"saved {pdf.name}"
            if action != "get":
                if target.exists():
                    book.Save()
                else:
                    book.SaveAs(str(target), 51)  # xlOpenXMLWorkbook
            return result
        finally:
            book.Close(False)


def _excel_file_only(action: str, path: str, sheet: str, cell: str, values, look: dict) -> str:
    from openpyxl import Workbook, load_workbook

    if action not in ("set", "get", "format"):
        raise RuntimeError(f"excel {action} needs Microsoft Excel or LibreOffice")
    target = _excel_file(path)
    with _file_lock(target):
        book = load_workbook(target) if target.exists() else Workbook()
        if sheet and sheet not in book.sheetnames:
            book.create_sheet(sheet)
        page = book[sheet] if sheet else book.active
        if action == "get":
            found = page[_cell(cell)]
            if isinstance(found, tuple):
                return str([[c.value for c in row] for row in found])[:MAX_TEXT]
            return str(found.value)
        if action == "format":
            _format_openpyxl(page, cell, look)
            book.save(target)
            return f"formatted {cell.upper()}"
        rows = _rows(values)
        top = page[_cell(cell).split(":")[0]]
        for r, row in enumerate(rows):
            for c, value in enumerate(row):
                page.cell(row=top.row + r, column=top.column + c, value=value)
        book.save(target)
    return f"wrote {sum(map(len, rows))} cells from {cell.upper()}"


def _format_openpyxl(page, cell: str, look: dict) -> None:
    from openpyxl.styles import Font, PatternFill
    from openpyxl.utils import get_column_letter

    top, left, bottom, right = _bounds(cell)
    for row in page.iter_rows(min_row=top + 1, max_row=bottom + 1, min_col=left + 1, max_col=right + 1):
        for item in row:
            if look["bold"] or look["colour"]:
                item.font = Font(bold=look["bold"] or item.font.bold, color=look["colour"].lstrip("#") or None)
            if look["fill"]:
                item.fill = PatternFill("solid", fgColor=look["fill"].lstrip("#"))
            if look["number_format"]:
                item.number_format = look["number_format"]
    if look["width"]:
        for column in range(left + 1, right + 2):
            page.column_dimensions[get_column_letter(column)].width = look["width"]


def _excel_live(doc, action: str, sheet: str, cell: str, values, look: dict) -> str:
    """The workbook is open in LibreOffice: write into it live and put the agent's cursor on the cell."""
    top, left, bottom, right = _bounds(cell)
    if action == "get":
        values, spot = calc.read(doc, sheet, top, left, bottom, right)
        if spot:
            aim(*spot)
        return str(values)[:MAX_TEXT]
    if action == "format":
        spot = calc.style(doc, sheet, top, left, bottom, right, look["bold"], look["fill"], look["width"],
                          look["number_format"], look["colour"])
        result = f"formatted {cell.upper()}"
    elif action == "set":
        rows = _rows(values)
        spot = calc.write(doc, sheet, top, left, rows)
        result = f"wrote {sum(map(len, rows))} cells from {cell.upper()}"
    else:
        raise RuntimeError(f"excel {action} needs Microsoft Excel")
    if spot:
        aim(*spot)
    return result + " in the open workbook"


def _word(action: str, path: str, text: str, find: str) -> str:
    if not com_ready():
        raise RuntimeError("word needs Microsoft Word on Windows; use write_file for plain text")
    target = inside(path if path.lower().endswith((".docx", ".doc")) else path + ".docx")
    with _app("Word") as word:
        document = word.Documents.Open(str(target)) if target.exists() else word.Documents.Add()
        try:
            if action == "read":
                return str(document.Content.Text)[:MAX_TEXT]
            if action == "append":
                document.Content.InsertAfter(text)
                result = f"added {len(text)} characters"
            elif action == "replace":
                if not find:
                    raise ValueError("replace needs find")
                search = document.Content.Find
                done = search.Execute(find, False, False, False, False, False, True, 1, False, text, 2)
                result = f"replaced {find!r}" if done else f"{find!r} not found"
            else:
                pdf = target.with_suffix(".pdf")
                document.SaveAs2(str(pdf), 17)  # wdFormatPDF
                return f"saved {pdf.name}"
            if target.exists():
                document.Save()
            else:
                document.SaveAs2(str(target), 16)  # wdFormatDocumentDefault
            return result
        finally:
            document.Close(False)


def office(app: str, action: str, path: str, sheet: str = "", cell: str = "", values=None, text: str = "",
           find: str = "", macro: str = "", bold: bool = False, fill: str = "", width: float = 0,
           number_format: str = "", colour: str = "") -> str:
    """excel: open (show the workbook so the person can watch), set or get cells, format a range (bold, fill,
    colour, number_format, width), run a macro, or save as PDF. word: read, append text, find and replace, or
    save as PDF. The person's mouse and keyboard are never used."""
    if app == "excel":
        if action not in EXCEL:
            raise ValueError(f"excel action must be one of {', '.join(EXCEL)}")
        target = _excel_file(path)
        if action == "open":
            if not calc.available():
                raise RuntimeError("showing a workbook live needs LibreOffice; the other actions work without it")
            if not target.exists():
                _excel_file_only("set", path, sheet, "A1", [[""]], {})
            calc.open_document(target)
            return f"opened {target.name} in LibreOffice Calc; agents now write into it live"
        if action in ("set", "format") and not cell:
            raise ValueError(f"{action} needs cell, like A1 or A1:C4")
        look = {"bold": bool(bold), "fill": str(fill), "width": float(width or 0),
                "number_format": str(number_format), "colour": str(colour)}
        doc = calc.find(target)
        if doc is not None:
            return _excel_live(doc, action, sheet, cell, values, look)
        if com_ready() and action != "format":
            return _excel_com(action, path, sheet, cell, values, macro)
        return _excel_file_only(action, path, sheet, cell, values, look)
    if app == "word":
        if action not in WORD:
            raise ValueError(f"word action must be one of {', '.join(WORD)}")
        return _word(action, path, text, find)
    raise ValueError("app must be excel or word")
