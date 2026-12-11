"""Every scenario's reference program, run in a temp dir, passes that scenario's own validators."""

import json
import subprocess
import sys

import pytest

from conftest import SCRIPTS
from verify_outputs import verify

pytest.importorskip("PIL")
pytest.importorskip("openpyxl")

CATALOG = json.loads((SCRIPTS / "scenarios.json").read_text(encoding="utf-8"))


def test_catalog_has_twenty_scenarios_with_references():
    assert len(CATALOG) == 20
    assert all(spec.get("reference") for spec in CATALOG.values())


@pytest.mark.parametrize("name", sorted(CATALOG))
def test_reference_satisfies_validators(name, tmp_path):
    spec = CATALOG[name]
    ws = tmp_path / "ws"
    ws.mkdir()
    program = tmp_path / "ref.py"
    program.write_text(spec["reference"].replace("{ws}", str(ws)), encoding="utf-8")
    proc = subprocess.run([sys.executable, str(program)], capture_output=True, text=True, timeout=120)
    assert proc.returncode == 0, proc.stderr[-800:]
    for rel, needles in spec.get("files", {}).items():
        text = (ws / rel).read_text(encoding="utf-8", errors="replace")
        for needle in needles:
            assert needle in text, f"{rel} lacks {needle!r}"
    for rel in spec.get("exists", []):
        assert (ws / rel).exists(), rel
    verify(name, ws)  # content-level checks beyond the substring validators
