#!/usr/bin/env python3
"""Offline pre-flight check for supabase/migrations-pending. Makes no network call and no database connection.

    scripts/supabase/migration_dry_run.py                 # checks supabase/migrations-pending
    scripts/supabase/migration_dry_run.py --dir DIR       # checks another directory

Checks, in filename order:
  * Every forward file is <YYYYMMDDHHMMSS>_<lower_snake_name>.sql, and the timestamp is a real date.
  * Every forward file has a matching <same stem>.down.sql, and every down file has a forward file.
  * No two forward files share a version prefix (Supabase keys migrations on the version).
  * No statement drops a table, a policy or a column unless a backup note comes earlier in the same file.
    Forward and down files are both scanned: a rollback that drops rows needs the same note.

A backup note is a line of the form  -- backup: <reference>  with a non-empty reference, for example the
key of the schema dump written by scripts/supabase/backup_schema.py. Only a note earlier in the file counts.

Comments and string literals are blanked before the drop statements are matched, so commented-out SQL and
text inside quotes never trigger a finding. Dollar-quoted bodies are scanned as code, which is deliberately
strict: a DROP inside a function body that runs later still needs the note.

Exit status: 0 when clean, 1 when there are findings, 2 when the directory does not exist.
Other .sql-less files in the directory are listed as skipped, not checked.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DIR = REPO_ROOT / "supabase" / "migrations-pending"
TIMESTAMP_FORMAT = "%Y%m%d%H%M%S"

UP_RE = re.compile(r"^(\d{14})_([a-z0-9_]+)\.sql$")
DOWN_RE = re.compile(r"^(\d{14})_([a-z0-9_]+)\.down\.sql$")
BACKUP_NOTE_RE = re.compile(r"^\s*--\s*backup:\s*(\S.*?)\s*$", re.IGNORECASE)

# Destructive statements, by the object they remove. Matched against SQL with comments and strings blanked.
# ALTER TABLE ... DROP takes the column form when the next word is not a constraint, default, not-null or identity
# clause. The COLUMN keyword is optional in Postgres, so `drop y` and `drop column y` are both caught.
DESTRUCTIVE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("table", re.compile(r"\bdrop\s+table\b", re.IGNORECASE)),
    ("policy", re.compile(r"\bdrop\s+policy\b", re.IGNORECASE)),
    (
        "column",
        re.compile(
            r"\balter\s+table\b[^;]*?\bdrop\s+(?:column\b|(?!(?:constraint|default|not|identity|expression)\b)\w)",
            re.IGNORECASE,
        ),
    ),
)


@dataclass(frozen=True)
class Finding:
    file: str
    message: str

    def render(self) -> str:
        return f"{self.file}: {self.message}"


@dataclass
class ScanResult:
    directory: Path
    forward: list[str] = field(default_factory=list)
    down: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    findings: list[Finding] = field(default_factory=list)


def _blank(text: str) -> str:
    """Replace every character except newlines with a space, so line numbers survive."""
    return "".join("\n" if ch == "\n" else " " for ch in text)


def _skip_quoted(sql: str, start: int, quote: str) -> int:
    """Index just past the quoted run that opens at start. A doubled quote inside is an escape."""
    j = start + 1
    while j < len(sql):
        if sql[j] == quote:
            if j + 1 < len(sql) and sql[j + 1] == quote:
                j += 2
                continue
            return j + 1
        j += 1
    return len(sql)


def strip_sql_comments(sql: str) -> str:
    """SQL with -- and /* */ comments and quoted text blanked. Newlines are kept, so line numbers hold."""
    out: list[str] = []
    i = 0
    while i < len(sql):
        ch = sql[i]
        nxt = sql[i + 1] if i + 1 < len(sql) else ""
        if ch == "-" and nxt == "-":
            end = sql.find("\n", i)
            end = len(sql) if end == -1 else end
            out.append(_blank(sql[i:end]))
            i = end
        elif ch == "/" and nxt == "*":
            end = sql.find("*/", i + 2)
            end = len(sql) if end == -1 else end + 2
            out.append(_blank(sql[i:end]))
            i = end
        elif ch in ("'", '"'):
            end = _skip_quoted(sql, i, ch)
            out.append(ch + _blank(sql[i + 1 : end - 1]) + (ch if end - 1 > i else ""))
            i = end
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def find_destructive(sql: str) -> list[tuple[int, str]]:
    """(line, object kind) for each destructive statement, in file order."""
    code = strip_sql_comments(sql)
    hits = [
        (code.count("\n", 0, match.start()) + 1, kind)
        for kind, pattern in DESTRUCTIVE_PATTERNS
        for match in pattern.finditer(code)
    ]
    return sorted(hits)


def find_backup_note_lines(sql: str) -> list[int]:
    """Line numbers of every backup note that has a non-empty reference."""
    return [number for number, line in enumerate(sql.splitlines(), start=1) if BACKUP_NOTE_RE.match(line)]


def check_sql_content(name: str, sql: str) -> list[Finding]:
    notes = find_backup_note_lines(sql)
    findings: list[Finding] = []
    for line, kind in find_destructive(sql):
        if any(note < line for note in notes):
            continue
        findings.append(
            Finding(
                name,
                f"line {line} drops a {kind} without a preceding backup note ('-- backup: <reference>')",
            )
        )
    return findings


def _check_timestamp(name: str, version: str) -> list[Finding]:
    try:
        datetime.strptime(version, TIMESTAMP_FORMAT)
    except ValueError:
        return [Finding(name, f"timestamp {version} is not a valid YYYYMMDDHHMMSS date")]
    return []


def _check_pairing(forward: list[str], down: list[str]) -> list[Finding]:
    findings: list[Finding] = []
    forward_set, down_set = set(forward), set(down)
    versions: dict[str, list[str]] = {}
    for name in forward:
        versions.setdefault(name.split("_", 1)[0], []).append(name)
        expected = name[: -len(".sql")] + ".down.sql"
        if expected not in down_set:
            findings.append(Finding(name, f"missing rollback file {expected}"))
    for version, names in versions.items():
        if len(names) > 1:
            findings.extend(Finding(n, f"version {version} is shared with {', '.join(sorted(names))}") for n in names)
    for name in down:
        expected = name.replace(".down.sql", ".sql")
        if expected not in forward_set:
            findings.append(Finding(name, f"rollback file has no forward migration {expected}"))
    return findings


def _check_name(name: str) -> list[Finding]:
    match = UP_RE.match(name) or DOWN_RE.match(name)
    if match is None:
        return [
            Finding(
                name,
                "name must be <14-digit timestamp>_<lowercase_name>.sql or .down.sql",
            )
        ]
    return _check_timestamp(name, match.group(1))


def scan_directory(directory: Path) -> ScanResult:
    result = ScanResult(directory=directory)
    entries = sorted(p.name for p in directory.iterdir() if p.is_file())
    # Case-insensitive on purpose: FOO.SQL is a finding, not a silent skip.
    result.skipped = [n for n in entries if not n.lower().endswith(".sql")]
    for name in (n for n in entries if n.lower().endswith(".sql")):
        if DOWN_RE.match(name):
            result.down.append(name)
        else:
            result.forward.append(name)
        result.findings.extend(_check_name(name))
        try:
            sql = (directory / name).read_text(encoding="utf-8")
        except UnicodeDecodeError:
            result.findings.append(Finding(name, "file is not valid UTF-8"))
            continue
        result.findings.extend(check_sql_content(name, sql))
    result.findings.extend(_check_pairing(result.forward, result.down))
    return result


def _parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dir", type=Path, default=DEFAULT_DIR, help="migration directory to check")
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = _parse_args(argv)
    if not args.dir.is_dir():
        print(f"error: {args.dir} is not a directory", file=sys.stderr)
        return 2
    result = scan_directory(args.dir)
    for finding in result.findings:
        print(finding.render())
    for name in result.skipped:
        print(f"skipped (not .sql): {name}")
    print(
        f"checked {len(result.forward)} migration(s) and {len(result.down)} rollback file(s) "
        f"in {result.directory}: {len(result.findings)} finding(s)"
    )
    return 1 if result.findings else 0


if __name__ == "__main__":
    sys.exit(main())
