"""Ask my PC: a private search index of the person's own documents. It is a file on this computer, built only from the
folders they chose, and is never uploaded. An answer holds paths and short extracts, with secrets hidden."""

from __future__ import annotations

import calendar
import re
import sqlite3
import subprocess
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from . import client, secrets, stop
from .guard import SECRET_PATHS

TEXT = {".txt", ".md", ".csv", ".tsv", ".json", ".html", ".htm", ".log", ".rtf", ".eml"}
OFFICE = {".docx": ("word/document.xml",), ".pptx": ("ppt/slides/",), ".xlsx": ("xl/sharedStrings.xml", "xl/worksheets/")}
OTHER = {".pdf", ".png", ".jpg", ".jpeg", ".heic", ".mp4", ".mov", ".doc", ".xls", ".ppt", ".zip"}
MAX_BYTES, MAX_CHARS, MAX_FILES = 40 * 1024 * 1024, 200_000, 100_000
SKIP_DIRS = {"node_modules", ".git", "__pycache__", "venv", ".venv", "Library", "AppData"}
MONTHS = {name.lower(): i for names in (calendar.month_name, calendar.month_abbr) for i, name in enumerate(names) if name}
STOP_WORDS = set("a an the is are was were where what which when who how my me i in on of for from to with and or find show file files document documents please did do have has it that this pc computer about any".split())
_lock = threading.Lock()


def _db() -> sqlite3.Connection:
    db = sqlite3.connect(client.config_dir() / "search.db", timeout=30)
    db.execute("create virtual table if not exists docs using fts5(name, body, path unindexed, tokenize='unicode61 remove_diacritics 2')")
    db.execute("create table if not exists files (path text primary key, id integer, modified real, size integer)")
    db.execute("create table if not exists folders (path text primary key)")
    return db


def _xml_text(data: bytes) -> str:
    try:
        return " ".join(t.strip() for t in ET.fromstring(data).itertext() if t.strip())
    except ET.ParseError:
        return ""


def text_of(path: Path) -> str:
    """A document's words; "" for a file whose content cannot be read (its name is still searchable)."""
    suffix = path.suffix.lower()
    if path.stat().st_size > MAX_BYTES:
        return ""
    if suffix in OFFICE:
        try:
            with zipfile.ZipFile(path) as archive:
                parts = [n for n in archive.namelist() if n.startswith(OFFICE[suffix]) and n.endswith(".xml") and archive.getinfo(n).file_size < MAX_BYTES]
                return " ".join(_xml_text(archive.read(n)) for n in sorted(parts))[:MAX_CHARS]
        except (zipfile.BadZipFile, OSError, KeyError):
            return ""
    if suffix == ".pdf":
        return _pdf(path)[:MAX_CHARS]
    text = path.read_text(encoding="utf-8", errors="ignore")[:MAX_CHARS] if suffix in TEXT else ""
    return re.sub(r"<[^>]+>", " ", text) if suffix in (".html", ".htm") else text


def _pdf(path: Path) -> str:
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    try:
        return " ".join(page.extract_text() or "" for page in PdfReader(path).pages[:200])
    except (PyPdfError, OSError, ValueError, KeyError, RecursionError):
        return ""


def folders() -> list[str]:
    with _lock, _db() as db:
        return [row[0] for row in db.execute("select path from folders order by path")]


def set_folders(paths: list[str]) -> None:
    """The folders to index. Everything from a folder that is no longer listed is removed at once."""
    chosen = [str(p) for raw in paths if (p := Path(raw).expanduser().resolve()).is_dir()]
    with _lock, _db() as db:
        db.execute("delete from folders")
        db.executemany("insert or ignore into folders values (?)", [(p,) for p in chosen])
        for path, doc in db.execute("select path, id from files").fetchall():
            if not any(Path(path).is_relative_to(c) for c in chosen):
                _drop(db, path, doc)


def _drop(db, path: str, doc: int) -> None:
    db.execute("delete from docs where rowid = ?", (doc,))
    db.execute("delete from files where path = ?", (path,))


def _walk(root: Path):
    try:
        inside = sorted(root.iterdir())
    except OSError:
        return  # one private folder (My Music inside Documents on Windows) must not hide the rest
    for path in inside:
        if path.name.startswith(".") or path.is_symlink():
            continue
        if path.is_dir():
            if path.name not in SKIP_DIRS:
                yield from _walk(path)
        elif path.suffix.lower() in TEXT | OTHER | OFFICE.keys() and not SECRET_PATHS.search(str(path)):
            yield path


def refresh() -> int:
    """Brings the index up to date. Only new and changed files are read. Returns how many were."""
    read, seen = 0, set()
    roots = folders()
    with _lock, _db() as db:
        known = {p: (i, m, s) for p, i, m, s in db.execute("select path, id, modified, size from files")}
        for root in roots:
            try:
                for path in _walk(Path(root)):
                    stop.check()
                    if len(seen) >= MAX_FILES:
                        break
                    seen.add(str(path))
                    try:
                        stat = path.stat()
                    except OSError:
                        continue  # gone since the folder was read
                    old = known.get(str(path))
                    if old and old[1:] == (stat.st_mtime, stat.st_size):
                        continue
                    if old:
                        _drop(db, str(path), old[0])
                    body = secrets.mask(text_of(path))
                    doc = db.execute("insert into docs (name, body, path) values (?, ?, ?)", (re.sub(r"[_\-.]", " ", path.name), body, str(path))).lastrowid
                    db.execute("insert into files values (?, ?, ?, ?)", (str(path), doc, stat.st_mtime, stat.st_size))
                    read += 1
            except PermissionError:
                continue  # the system keeps this folder private
        for path, (doc, *_rest) in known.items():
            if path not in seen:
                _drop(db, path, doc)
    return read


def _when(question: str, now: float) -> tuple[float, float] | None:
    """The dates a question names: "from March", "in 2025", "last week", "yesterday"."""
    low, today = question.lower(), time.localtime(now)
    start_of_day = time.mktime((*today[:3], 0, 0, 0, 0, 0, -1))
    if "yesterday" in low:
        return start_of_day - 86400, start_of_day
    if "today" in low:
        return start_of_day, now + 1
    if match := re.search(r"last (week|month|year)", low):
        days = {"week": 7, "month": 31, "year": 366}[match[1]]
        return now - days * 86400, now + 1
    year = re.search(r"\b(20\d\d)\b", low)
    month = next((MONTHS[w] for w in re.findall(r"[a-z]+", low) if w in MONTHS and (w != "may" or re.search(r"(from|in|of|since) may|may 20", low))), 0)
    if month:
        y = int(year[1]) if year else today.tm_year - (month > today.tm_mon)
        return time.mktime((y, month, 1, 0, 0, 0, 0, 0, -1)), time.mktime((y, month + 1, 1, 0, 0, 0, 0, 0, -1))
    if year:
        return time.mktime((int(year[1]), 1, 1, 0, 0, 0, 0, 0, -1)), time.mktime((int(year[1]) + 1, 1, 1, 0, 0, 0, 0, 0, -1))
    return None


def _terms(question: str) -> list[str]:
    words = re.findall(r"[^\W_]+", question.lower())
    return [w for w in words if w not in STOP_WORDS and w not in MONTHS and w not in ("last", "week", "month", "year", "yesterday", "today") and not re.fullmatch(r"20\d\d", w)]


def search(question: str, limit: int = 8, now: float | None = None) -> list[dict]:
    """The best matches. The month in "invoice from March" matches the file's date or the word in its text or name."""
    now = now or time.time()
    terms, when = _terms(question), _when(question, now)
    named = [w for w in re.findall(r"[a-z]+", question.lower()) if w in MONTHS]
    if not terms and not when:
        return []
    # One star per word: "invoice" also finds "invoices".
    match = " AND ".join(f'"{t[:-1] if len(t) > 4 and t.endswith("s") else t}"*' for t in terms)
    with _lock, _db() as db:
        rows = db.execute("select d.path, snippet(docs, 1, '', '', ' … ', 18), f.modified, bm25(docs, 4.0, 1.0), d.name || ' ' || substr(d.body, 1, 20000) from docs d join files f on f.id = d.rowid "
                          "where docs match ? order by 4 limit 200", (match,)).fetchall() if match else \
            db.execute("select f.path, '', f.modified, 0.0, '' from files f where modified >= ? and modified < ? order by modified desc limit 200", when).fetchall()
    found = []
    for path, extract, modified, rank, text in rows:
        inside = bool(when and when[0] <= modified < when[1])
        words = bool(named and any(re.search(rf"\b{n[:3]}", text.lower()) for n in named))
        if when and not inside and not words:
            continue
        found.append({"path": path, "modified": time.strftime("%Y-%m-%d", time.localtime(modified)), "extract": extract.strip()[:240], "score": rank - 2 * inside - 3 * words})
    return sorted(found, key=lambda f: f["score"])[:limit]


_said = {"files": 0, "folders": []}


def stats() -> dict:
    """For the website. While a long first read goes on this answers what was last known: looking for tasks must not wait."""
    if not _lock.acquire(timeout=0.5):
        return dict(_said)
    try:
        with _db() as db:
            _said.update(files=db.execute("select count(*) from files").fetchone()[0], folders=[r[0] for r in db.execute("select path from folders order by path")])
    finally:
        _lock.release()
    return dict(_said)


def answer(question: str) -> str:
    if not folders():
        return "Ask my PC is off: no folder is chosen. The person can choose folders in Connected devices, Ask my PC."
    refresh()
    found = search(question)
    if not found:
        return "Nothing on this computer matches. Try fewer or other words."
    return "\n".join(f"{i}. {f['path']} (changed {f['modified']})" + (f"\n   {f['extract']}" if f["extract"] else "") for i, f in enumerate(found, 1))


def reveal(path: str) -> str:
    """Shows a found file in the file manager. Only files from the index can be opened this way."""
    from .tools import SYSTEM

    with _lock, _db() as db:
        if not db.execute("select 1 from files where path = ?", (path,)).fetchone():
            raise ValueError("that file is not in the search index")
    if SYSTEM == "Windows":
        subprocess.Popen(["explorer", "/select,", path])
    else:
        subprocess.Popen(["open", "-R", path] if SYSTEM == "Darwin" else ["xdg-open", str(Path(path).parent)])
    return f"opened the folder of {Path(path).name}"
