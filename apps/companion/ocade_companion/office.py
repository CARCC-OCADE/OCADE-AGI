"""Excel and Word through their own automation interface (COM), in a hidden instance of their own.

DispatchEx starts a separate, invisible Excel or Word, so the person's open documents and windows are never
touched and no mouse or keyboard is used. Without Office (or off Windows), Excel cells are read and written
with openpyxl instead, which needs no app at all. Every path stays inside the OCADE workspace."""

from __future__ import annotations

import importlib.util
import platform
import re
from contextlib import contextmanager

from .tools import _cell as _number
from .tools import inside

EXCEL = ("set", "get", "macro", "pdf")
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


def _excel_file_only(action: str, path: str, sheet: str, cell: str, values) -> str:
    from openpyxl import Workbook, load_workbook

    if action not in ("set", "get"):
        raise RuntimeError(f"excel {action} needs Microsoft Excel on Windows")
    target = _excel_file(path)
    book = load_workbook(target) if target.exists() else Workbook()
    page = book[sheet] if sheet else book.active
    if action == "get":
        found = page[_cell(cell)]
        if isinstance(found, tuple):
            return str([[c.value for c in row] for row in found])[:MAX_TEXT]
        return str(found.value)
    rows = _rows(values)
    top = page[_cell(cell).split(":")[0]]
    for r, row in enumerate(rows):
        for c, value in enumerate(row):
            page.cell(row=top.row + r, column=top.column + c, value=value)
    book.save(target)
    return f"wrote {sum(map(len, rows))} cells from {cell.upper()}"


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
           find: str = "", macro: str = "") -> str:
    """excel: set or get cells, run a macro, or save as PDF. word: read, append text, find and replace, or
    save as PDF. Office runs hidden; the person's windows, mouse and keyboard are left alone."""
    if app == "excel":
        if action not in EXCEL:
            raise ValueError(f"excel action must be one of {', '.join(EXCEL)}")
        if com_ready():
            return _excel_com(action, path, sheet, cell, values, macro)
        return _excel_file_only(action, path, sheet, cell, values)
    if app == "word":
        if action not in WORD:
            raise ValueError(f"word action must be one of {', '.join(WORD)}")
        return _word(action, path, text, find)
    raise ValueError("app must be excel or word")
