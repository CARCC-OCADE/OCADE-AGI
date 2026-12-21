"""A cold Remote Config read of profile B from inside profile A's bound scope completes.

The first read of a profile takes that profile's fetch lock and resolves the plane bearer. Nothing
on that path may rebind the bound scope to B: building B's terminal policy reads B's config, the
same fetch, which would then wait on its own lock forever. Real imports in a fresh interpreter, as
boot runs; the in-process suites stub the credential and cannot see it.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from .stub_plane import TOKEN, StubPlane, remote_env

REPO = Path(__file__).resolve().parents[3]
HARD_TIMEOUT_S = 60  # a healthy run takes about a second; the deadlock never ends


def _run(args, env):
    try:
        return subprocess.run(args, cwd=REPO, env=env, capture_output=True, text=True, timeout=HARD_TIMEOUT_S,
                              stdin=subprocess.DEVNULL, check=False)
    except subprocess.TimeoutExpired as exc:
        pytest.fail(f"{args[1:]} did not finish in {HARD_TIMEOUT_S}s: the first remote read deadlocked.\n"
                    f"{(exc.stderr or b'')[-3000:]!r}")


def _value(proc) -> str:
    assert proc.returncode == 0, proc.stderr[-3000:]
    lines = [ln for ln in proc.stdout.splitlines() if ln.startswith("RESULT=")]
    assert lines, proc.stdout[-2000:] + proc.stderr[-2000:]
    return json.loads(lines[-1][len("RESULT="):])


CROSS_PROFILE_READ = """
import json, os
from pathlib import Path
home = Path(os.environ["OCADE_HOME"])
from agent.runtime_scope import bind_profile_scope
from ocade_cli.config_backend import get_config_backend
with bind_profile_scope(home / "profiles" / "a", hydrate_secrets=False):
    get_config_backend()._state(home / "profiles" / "b")  # B's first read, while A is bound
from ocade_scope import current_scope
assert current_scope() is None
print("RESULT=" + json.dumps("ok"))
"""


def test_cold_read_of_another_profile_inside_a_bound_scope_completes(tmp_path):
    home = tmp_path / ".ocade"
    for name in ("a", "b"):
        (home / "profiles" / name).mkdir(parents=True)
    with StubPlane() as plane:
        env = {k: v for k, v in os.environ.items() if k in {"PATH", "LANG", "TZ", "TMPDIR", "PYTHONHASHSEED"}}
        env.update(HOME=str(tmp_path), OCADE_HOME=str(home), PYTHONPATH=str(REPO), PYTHONDONTWRITEBYTECODE="1",
                   **remote_env(plane))
        assert _value(_run([sys.executable, "-c", CROSS_PROFILE_READ], env)) == "ok"
        gets = [r for r in plane.requests if r["method"] == "GET"]
        assert {r["profile"] for r in gets} >= {"b"} and {r["auth"] for r in gets} == {f"Bearer {TOKEN}"}
