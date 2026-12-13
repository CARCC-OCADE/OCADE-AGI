"""Crash-test children must use their fake service authority in the real CLI."""

import json
import os
from pathlib import Path
import subprocess
import sys


def test_migration_child_discovers_its_fixture_backend(tmp_path):
    (tmp_path / "config.yaml").write_text("model:\n  default: fixture-model\n", encoding="utf-8")
    result = subprocess.run(
        [sys.executable, "-m", "tests.ocade_cli.backend_migration_race_host", "gateway", "migrate",
         "--backends", "--apply", "--dry-run", "--json"],
        cwd=Path(__file__).resolve().parents[2],
        env={**os.environ, "OCADE_HOME": str(tmp_path)},
        capture_output=True, text=True, encoding="utf-8", timeout=60, check=False,
    )
    assert result.returncode == 0, result.stderr
    plan = json.loads(result.stdout)["plan"]
    assert plan["old_backend"]["supervisor"] == "systemd"
    assert plan["old_backend"]["unit"] == "ocade-dashboard.service"
    assert not plan["nothing_to_do"]
