"""Content-level verification of each scenarios.json scenario's output files.

The driver's `files`/`exists` validators are substring and existence checks; this module re-checks what
they cannot (real image sizes and pixels, xlsx formula, sqlite rows, zip members, git history, valid JSON,
syntax of generated code, sort timing). Usage: ``python verify_outputs.py <scenario> <workspace-dir>``
(e.g. against a downloaded ``workspace-linux/scn-<name>``) or import ``verify(name, ws)``."""

import ast
import csv
import json
import re
import sqlite3
import subprocess
import sys
import zipfile
from pathlib import Path


def _t(ws: Path, rel: str) -> str:
    return (ws / rel).read_text(encoding="utf-8", errors="replace")


def _lines(ws: Path, rel: str) -> list[str]:
    return [x.strip() for x in _t(ws, rel).splitlines() if x.strip()]


def _py(ws: Path, rel: str) -> str:
    src = _t(ws, rel)
    ast.parse(src)
    return src


def excel(ws):
    sales = list(csv.reader((ws / "sales.csv").open()))
    assert sales[0] == ["product", "units", "price"] and len(sales) == 4, sales
    rows = list(csv.reader((ws / "totals.csv").open()))
    assert rows[0] == ["product", "total"], rows
    got = {r[0]: float(r[1]) for r in rows[1:]}
    assert got == {"apple": 25, "pear": 12, "plum": 10.5, "TOTAL": 47.5}, got
    assert rows[-1][0] == "TOTAL"


def spreadsheet_formulas(ws):
    from openpyxl import load_workbook
    sheet = load_workbook(ws / "book.xlsx").active
    assert [sheet.cell(i, 1).value for i in range(1, 6)] == [1, 2, 3, 4, 5]
    assert re.fullmatch(r"=SUM\(A1:A5\)", str(sheet["B1"].value).replace(" ", "").upper()), sheet["B1"].value
    assert _lines(ws, "result.txt") == ["15"]


def photo_resize(ws):
    from PIL import Image
    a, b = Image.open(ws / "in.png"), Image.open(ws / "out.png")
    assert a.size == (64, 64), a.size
    assert b.size == (32, 32), b.size
    assert b.mode in ("L", "LA"), b.mode
    r, g, bl = a.convert("RGB").getpixel((5, 5))
    assert r > 200 and g < 60 and bl < 60, (r, g, bl)
    assert _lines(ws, "size.txt") == ["32x32"]


def photo_filter(ws):
    from PIL import Image, ImageChops
    g, b = Image.open(ws / "grad.png").convert("RGB"), Image.open(ws / "blurred.png").convert("RGB")
    assert g.size == b.size == (100, 50), (g.size, b.size)
    left, right = g.getpixel((0, 25)), g.getpixel((99, 25))
    assert left[2] > 200 and left[0] < 60, left  # blue end
    assert min(right) > 200, right  # white end
    assert ImageChops.difference(g, b).getbbox() is not None, "blurred.png is identical to grad.png"
    assert _lines(ws, "dims.txt") == ["100x50"]


def coding_tests(ws):
    _py(ws, "fizz.py")
    _py(ws, "test_fizz.py")
    proc = subprocess.run([sys.executable, "-c",
                           "from fizz import fizzbuzz as f;"
                           "assert [f(3),f(5),f(15),f(7),f(1)]==['Fizz','Buzz','FizzBuzz','7','1']"],
                          cwd=ws, capture_output=True, text=True, timeout=60)
    assert proc.returncode == 0, proc.stderr
    assert _lines(ws, "run.txt") == ["PASS"]


def coding_refactor(ws):
    _py(ws, "messy.py")
    clean = _py(ws, "clean.py")
    assert "for" in _t(ws, "messy.py")
    assert "[" in clean and " for " in clean, "clean.py has no list comprehension"
    for mod in ("messy", "clean"):
        proc = subprocess.run([sys.executable, "-c",
                               f"import {mod}, inspect;"
                               f"fs=[o for n,o in vars({mod}).items() if inspect.isfunction(o)];"
                               "assert any(f([1,2,3,4])==20 for f in fs), 'no function returns 20'"],
                              cwd=ws, capture_output=True, text=True, timeout=60)
        assert proc.returncode == 0, mod + ": " + proc.stderr[-300:]
    assert _lines(ws, "answer.txt") == ["20"]


def speed_sort(ws):
    _py(ws, "bench.py")
    src = _t(ws, "bench.py")
    assert "200000" in src.replace("_", "") and "perf_counter" in src and "sorted" in src
    m = re.fullmatch(r"sorted_ok\s+([0-9.]+(?:e-?\d+)?)s?", _t(ws, "bench.txt").strip())
    assert m, _t(ws, "bench.txt")
    secs = float(m.group(1))
    assert 0 < secs < 5, secs  # sorted() of 200k ints takes ~0.03-0.3 s; a bubble sort would take minutes


def optimization(ws):
    _py(ws, "slow.py")
    fast = _py(ws, "fast.py")
    assert "lru_cache" in fast or "cache" in fast or "memo" in fast.lower() or "{" in fast, "fast.py not memoized"
    out = subprocess.run([sys.executable, "fast.py"], cwd=ws, capture_output=True, text=True, timeout=30)
    assert out.returncode == 0 and "23416728348467685" in out.stdout, out
    assert _lines(ws, "fib80.txt") == ["23416728348467685"]


def gui_html(ws):
    html = _t(ws, "index.html")
    assert re.search(r"<h1[^>]*>\s*Hello OCADE\s*</h1>", html, re.I), "heading"
    assert re.search(r"<button[^>]*id=[\"']go[\"']", html, re.I), "button#go"
    script = re.search(r"<script[^>]*>(.*?)</script>", html, re.S | re.I)
    assert script and "Clicked" in script.group(1), "inline script sets Clicked"
    assert "click" in script.group(1) or "onclick" in html, "click handler"
    assert "<script" in html and "src=" not in script.group(0).split(">")[0]
    assert _lines(ws, "check.txt") == ["OK"]


def gui_tkinter(ws):
    src = _py(ws, "app.py")
    assert "tkinter" in src and "Label" in src and "Button" in src and "mainloop" not in src
    assert "destroy" in src
    assert _lines(ws, "gui.txt") in (["built"], ["built-skipped"])


def os_report(ws):
    lines = _lines(ws, "os.txt")
    assert len(lines) == 3, lines
    assert lines[0] in ("Linux", "Darwin", "Windows"), lines[0]
    assert re.fullmatch(r"(Python )?3\.\d+\.\d+", lines[1]), lines[1]
    assert Path(lines[2]).is_absolute() and Path(lines[2]).name == ws.name, lines[2]


def os_files(ws):
    listed = _lines(ws, "tree.txt")
    assert {"a", "a/b", "a/b/c"} <= set(listed) and len(listed) >= 6, listed
    assert all(p.startswith("a") and not p.startswith("/") for p in listed)
    assert (ws / "a" / "b").is_dir() and not (ws / "a" / "b" / "c").exists(), "a/b/c must be deleted, a/b kept"
    assert (ws / "a" / "note.txt").exists() and (ws / "a" / "b" / "note.txt").exists()


def sql(ws):
    rows = sqlite3.connect(ws / "db.sqlite").execute("select name, age from people order by name").fetchall()
    assert rows == [("Ann", 30), ("Bob", 25), ("Cy", 35)], rows
    assert _lines(ws, "oldest.txt") == ["Cy"]


def json_transform(ws):
    data = json.loads(_t(ws, "data.json"))
    assert isinstance(data, list) and len(data) == 3
    assert all(isinstance(d, dict) and "id" in d and isinstance(d.get("tags"), list) for d in data)
    flat = json.loads(_t(ws, "flat.json"))
    assert flat == {str(d["id"]): len(d["tags"]) for d in data}, flat


def regex_text(ws):
    assert "555-0101" in _t(ws, "text.txt") and "555-0202" in _t(ws, "text.txt")
    assert _lines(ws, "phones.txt") == ["555-0101", "555-0202"]


def web_summary(ws):
    text = _t(ws, "summary.txt").strip()
    assert "example" in text.lower() and len(text) > 20
    assert len(re.findall(r"[.!?](?:\s|$)", text)) <= 2, "more than two sentences"


def markdown_report(ws):
    md = _t(ws, "report.md")
    assert re.match(r"\s*#\s+\S", md), "title"
    assert len(re.findall(r"^\s*[-*]\s+\S", md, re.M)) == 3, "three bullets"
    table = [x for x in md.splitlines() if x.strip().startswith("|")]
    assert len(table) == 4, table  # header + separator + two rows
    assert re.fullmatch(r"\|?[\s:|-]+\|?", table[1]) and all(x.count("|") >= 3 for x in table)


def archive(ws):
    with zipfile.ZipFile(ws / "files.zip") as z:
        assert z.testzip() is None
        names = [n for n in z.namelist() if not n.endswith("/")]
    assert len(names) == 3, names
    out = ws / "out"
    extracted = [p for p in out.rglob("*") if p.is_file()]
    assert sorted(p.name for p in extracted) == sorted(Path(n).name for n in names), extracted
    assert _lines(ws, "count.txt") == ["3"]


def git_ops(ws):
    repo = ws / "repo"
    assert (repo / "a.txt").exists()  # .git is a hidden dir that upload-artifact drops
    log = subprocess.run(["git", "log", "--oneline"], cwd=repo, capture_output=True, text=True, timeout=30)
    if (repo / ".git").is_dir() and log.returncode == 0:
        assert len(log.stdout.strip().splitlines()) == 1 and log.stdout.strip().endswith("first")
    got = _lines(ws, "log.txt")
    assert len(got) == 1 and re.fullmatch(r"[0-9a-f]{7,40} first", got[0]), got


def math_units(ws):
    assert _lines(ws, "units.txt") == ["22.2", "8.05"]


def verify(name: str, ws) -> None:
    globals()[name.replace("-", "_")](Path(ws))


if __name__ == "__main__":
    verify(sys.argv[1], sys.argv[2])
    print("OK", sys.argv[1])
