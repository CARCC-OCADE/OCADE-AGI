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
