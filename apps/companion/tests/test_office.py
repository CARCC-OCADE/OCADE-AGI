"""Office in the background: Excel cells through COM on Windows, through openpyxl everywhere else."""

from __future__ import annotations

import pytest
from openpyxl import load_workbook

from ocade_companion import office, tools


@pytest.fixture(autouse=True)
def _workspace(tmp_path, monkeypatch):
    monkeypatch.setattr(tools, "_chosen", [tmp_path])
    monkeypatch.setattr(office, "com_ready", lambda: False)
    return tmp_path


def test_excel_cells_without_opening_excel(_workspace):
    ok, out = tools.run("office", {"app": "excel", "action": "set", "path": "budget", "cell": "b2",
                                   "values": [["Rent", "1200"], ["Coffee", 300]]})
    assert (ok, out) == (True, "wrote 4 cells from B2")
    page = load_workbook(_workspace / "budget.xlsx").active
    assert [[c.value for c in row] for row in page["B2:C3"]] == [["Rent", 1200], ["Coffee", 300]]
    assert tools.run("office", {"app": "excel", "action": "get", "path": "budget.xlsx", "cell": "C2"}) == (True, "1200")
    assert tools.run("office", {"app": "excel", "action": "get", "path": "budget", "cell": "B2:C2"}) == (True, "[['Rent', 1200]]")
    assert tools.run("office", {"app": "excel", "action": "set", "path": "budget", "cell": "A1", "values": "Total"})[0]
    assert load_workbook(_workspace / "budget.xlsx").active["A1"].value == "Total"


def test_office_refuses_what_it_cannot_do_here():
    cases = [
        ({"app": "excel", "action": "macro", "path": "b", "macro": "M"}, "needs Microsoft Excel"),
        ({"app": "word", "action": "append", "path": "d", "text": "hi"}, "needs Microsoft Word"),
        ({"app": "excel", "action": "set", "path": "b", "cell": "A1; DROP", "values": 1}, "cell must look like"),
        ({"app": "excel", "action": "fly", "path": "b"}, "excel action must be"),
        ({"app": "excel", "action": "get", "path": "../../etc/x", "cell": "A1"}, "outside the OCADE workspace"),
        ({"app": "paint", "action": "get", "path": "b"}, "app must be excel or word"),
    ]
    for args, message in cases:
        ok, out = tools.run("office", args)
        assert not ok and message in out, (args, out)


def test_agents_fill_one_workbook_at_once_without_losing_anything(_workspace):
    """Names, numbers and salaries go in from three agents at the same time while a fourth styles the header."""
    import threading

    from ocade_companion import team

    people = [("Asha", "98450 11223", "52000"), ("Ravi", "98860 44556", "61000"), ("Meera", "99000 77889", "58500")]
    jobs = {
        "Worker 1": [("set", "A1", [["Name"]])] + [("set", f"A{i + 2}", [[p[0]]]) for i, p in enumerate(people)],
        "Worker 2": [("set", "B1", [["Phone"]])] + [("set", f"B{i + 2}", [[p[1]]]) for i, p in enumerate(people)],
        "Worker 3": [("set", "C1", [["Salary"]])] + [("set", f"C{i + 2}", [[p[2]]]) for i, p in enumerate(people)],
    }
    results = []

    def agent(role, steps):
        tools.set_agent(role, team.COLOURS[role], background=True)
        try:
            for action, cell, values in steps:
                results.append(tools.run("office", {"app": "excel", "action": action, "path": "staff", "cell": cell,
                                                    "values": values}))
        finally:
            tools.set_agent("", "")

    threads = [threading.Thread(target=agent, args=job) for job in jobs.items()]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert all(ok for ok, _ in results), results
    ok, out = tools.run("office", {"app": "excel", "action": "format", "path": "staff", "cell": "A1:C1", "bold": True,
                                   "fill": "#1F2937", "colour": "#FFFFFF", "width": 18})
    assert ok, out
    assert tools.run("office", {"app": "excel", "action": "format", "path": "staff", "cell": "C2:C4",
                                "number_format": "#,##0"})[0]
    page = load_workbook(_workspace / "staff.xlsx").active
    assert [[c.value for c in row] for row in page["A1:C4"]] == [
        ["Name", "Phone", "Salary"], ["Asha", "98450 11223", 52000], ["Ravi", "98860 44556", 61000],
        ["Meera", "99000 77889", 58500]]
    assert page["A1"].font.bold and page["B1"].fill.fgColor.rgb.endswith("1F2937")
    assert page.column_dimensions["C"].width == 18 and page["C3"].number_format == "#,##0"


def test_open_explains_when_libreoffice_is_missing(monkeypatch):
    from ocade_companion import calc

    monkeypatch.setattr(calc, "available", lambda: False)
    ok, out = tools.run("office", {"app": "excel", "action": "open", "path": "staff"})
    assert not ok and "needs LibreOffice" in out
    ok, out = tools.run("office", {"app": "excel", "action": "set", "path": "staff", "values": [["x"]]})
    assert not ok and "needs cell" in out
