#!/usr/bin/env python3
"""Append one real-machine companion check result to a JSON Lines log.

    python scripts/ci/record_real_machine_result.py --check-id CRM-04 --platform ubuntu-24.04 \\
        --tester "A. Tester" --result PASS --evidence-path docs/companion-real-machine-evidence/CRM-04

Each run appends exactly one line to ``docs/companion-real-machine-results.jsonl``. The check ID and
result are closed sets, so an unknown value is refused before the file is opened. A NOT RUN result
must say why (``--reason``): a skipped check with no stated cause looks the same as a forgotten one.

Lines are written with LF endings even on Windows, because ``check_line_endings`` rejects CRLF in
tracked files.

Exit codes: 0 = appended, 2 = refused (bad or missing argument).
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone, UTC
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
RESULTS_PATH = REPO / "docs" / "companion-real-machine-results.jsonl"

CHECK_IDS = tuple(f"CRM-{number:02d}" for number in range(1, 11))
RESULTS = ("PASS", "FAIL", "NOT RUN")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Record one companion real-machine check result."
    )
    parser.add_argument(
        "--check-id", required=True, choices=CHECK_IDS, help="check ID from the runbook"
    )
    parser.add_argument(
        "--platform",
        required=True,
        help="host, e.g. windows-11, macos-14, ubuntu-24.04",
    )
    parser.add_argument("--tester", required=True, help="who ran the check")
    parser.add_argument("--result", required=True, choices=RESULTS)
    parser.add_argument(
        "--evidence-path",
        required=True,
        help="where the screenshot, log and exit code live",
    )
    parser.add_argument(
        "--reason", help="required for NOT RUN: why the check was not run"
    )
    parser.add_argument(
        "--results", type=Path, default=RESULTS_PATH, help=argparse.SUPPRESS
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _parser()
    args = parser.parse_args(argv)
    if args.result == "NOT RUN" and not args.reason:
        parser.error("--reason is required when --result is NOT RUN")

    record = {
        "check_id": args.check_id,
        "platform": args.platform,
        "tester": args.tester,
        "result": args.result,
        "evidence_path": args.evidence_path,
        "date": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    if args.reason:
        record["reason"] = args.reason

    args.results.parent.mkdir(parents=True, exist_ok=True)
    with args.results.open("a", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
