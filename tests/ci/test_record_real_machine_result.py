"""Behaviour of scripts/ci/record_real_machine_result.py: refusals leave the log untouched, valid calls append.

Regression guard for the real-machine companion runbook: a typo in a check ID or result must not
land in the results log, where it would read as a recorded outcome.
"""

import json
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path

import pytest

SCRIPT = (
    Path(__file__).resolve().parents[2]
    / "scripts"
    / "ci"
    / "record_real_machine_result.py"
)
EXPECTED_KEYS = {"check_id", "platform", "tester", "result", "evidence_path", "date"}


def _run(results: Path, *extra: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT), "--results", str(results), *extra],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def _base(**overrides: str) -> list[str]:
    fields = {
        "--check-id": "CRM-04",
        "--platform": "ubuntu-24.04",
        "--tester": "tester-a",
        "--result": "PASS",
        "--evidence-path": "docs/companion-real-machine-evidence/CRM-04",
    }
    fields.update(overrides)
    return [item for pair in fields.items() for item in pair]


def test_unknown_check_id_is_refused_and_log_is_not_created(tmp_path):
    results = tmp_path / "results.jsonl"

    proc = _run(results, *_base(**{"--check-id": "CRM-11"}))

    assert proc.returncode == 2
    assert "CRM-11" in proc.stderr
    assert not results.exists()


@pytest.mark.parametrize("bad_result", ["pass", "SKIP", "NOT_RUN"])
def test_unknown_result_is_refused_and_log_is_not_created(tmp_path, bad_result):
    results = tmp_path / "results.jsonl"

    proc = _run(results, *_base(**{"--result": bad_result}))

    assert proc.returncode == 2
    assert not results.exists()


def test_not_run_without_reason_is_refused(tmp_path):
    results = tmp_path / "results.jsonl"

    proc = _run(results, *_base(**{"--result": "NOT RUN"}))

    assert proc.returncode == 2
    assert "--reason" in proc.stderr
    assert not results.exists()


def test_valid_call_appends_one_line_with_the_recorded_fields(tmp_path):
    results = tmp_path / "results.jsonl"

    proc = _run(results, *_base())

    assert proc.returncode == 0, proc.stderr
    lines = results.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1
    record = json.loads(lines[0])
    assert set(record) == EXPECTED_KEYS
    assert record["check_id"] == "CRM-04"
    assert record["platform"] == "ubuntu-24.04"
    assert record["tester"] == "tester-a"
    assert record["result"] == "PASS"
    assert record["evidence_path"] == "docs/companion-real-machine-evidence/CRM-04"
    stamped = datetime.fromisoformat(record["date"])
    assert stamped.utcoffset() == timedelta(0)


def test_second_call_appends_and_does_not_overwrite(tmp_path):
    results = tmp_path / "results.jsonl"

    first = _run(results, *_base(**{"--check-id": "CRM-01"}))
    second = _run(
        results,
        *_base(
            **{
                "--check-id": "CRM-02",
                "--result": "NOT RUN",
                "--reason": "no Windows host",
            }
        ),
    )
    assert first.returncode == 0, first.stderr
    assert second.returncode == 0, second.stderr

    records = [
        json.loads(line) for line in results.read_text(encoding="utf-8").splitlines()
    ]
    assert [record["check_id"] for record in records] == ["CRM-01", "CRM-02"]
    assert records[1]["reason"] == "no Windows host"
