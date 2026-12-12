#!/usr/bin/env python3
"""Fail when a tracked entry point is not recorded as executable (mode 100755) in the index.

Git stores the executable bit per file. A source import into a filesystem or host without one
drops it silently, and the script then fails with "Permission denied" only where it is run
directly. Judged on the index modes from ``git ls-files -s``:

* ``scripts/*.sh``, ``scripts/ocade-python`` and ``scripts/run_tests.sh`` must be 100755;
* any other tracked regular file whose content starts with ``#!`` is a shebang entry point and
  must be 100755 too.

Symlinks and submodules are not judged. The shebang test reads the file from the working tree
(CI checks out a clean tree, and the clean-worktree check runs at the end of the lint job).

    python scripts/ci/check_exec_bits.py            # this checkout
    python scripts/ci/check_exec_bits.py --root DIR # another repository

Exit codes: 0 = every entry point is executable, 1 = at least one is not, 2 = git error.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

EXECUTABLE = "100755"
REGULAR_FILE_MODES = frozenset({"100644", "100755"})
NAMED_ENTRY_POINTS = frozenset({"scripts/ocade-python", "scripts/run_tests.sh"})
SHEBANG = b"#!"


@dataclass(frozen=True)
class Finding:
    path: str
    mode: str
    reason: str

    def __str__(self) -> str:
        return f"{self.path}: index mode {self.mode}, must be {EXECUTABLE} ({self.reason})"


class GitError(RuntimeError):
    pass


def tracked_regular_files(root: Path) -> list[tuple[str, str]]:
    proc = subprocess.run(
        ["git", "ls-files", "-s", "-z"], cwd=root, capture_output=True, check=False, timeout=120
    )
    if proc.returncode != 0:
        raise GitError(proc.stderr.decode("utf-8", errors="replace").strip())
    files = []
    for record in proc.stdout.split(b"\0"):
        if not record:
            continue
        meta, _, name = record.partition(b"\t")
        mode = meta.split(b" ", 1)[0].decode("ascii")
        if mode in REGULAR_FILE_MODES:
            files.append((name.decode("utf-8", errors="surrogateescape"), mode))
    return files


def entry_point_reason(root: Path, relative: str) -> str | None:
    if relative in NAMED_ENTRY_POINTS:
        return "named entry point"
    posix = PurePosixPath(relative)
    if posix.parent == PurePosixPath("scripts") and posix.suffix == ".sh":
        return "scripts/*.sh"
    path = root / relative
    if not path.is_file():
        return None  # deleted in the working tree; `git status` reports that, not this guard
    with path.open("rb") as handle:
        return "shebang entry point" if handle.read(len(SHEBANG)) == SHEBANG else None


def check(root: Path) -> list[Finding]:
    findings = []
    for relative, mode in tracked_regular_files(root):
        if mode == EXECUTABLE:
            continue
        reason = entry_point_reason(root, relative)
        if reason is not None:
            findings.append(Finding(relative, mode, reason))
    return findings


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    args = parser.parse_args()
    try:
        findings = check(args.root)
    except GitError as error:
        print(f"git ls-files failed: {error}", file=sys.stderr)
        return 2
    for finding in findings:
        print(finding)
    print(f"Exec-bit check: {len(findings)} violation(s)")
    return int(bool(findings))


if __name__ == "__main__":
    raise SystemExit(main())
