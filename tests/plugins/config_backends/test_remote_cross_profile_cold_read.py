"""A cold Remote Config read of profile B from inside profile A's bound scope completes.

A credential reader that selects B by moving the OCADE_HOME override to B while B's first fetch holds
B's fetch lock deadlocks: with a scope bound, that override move rebinds the WHOLE scope to B (the
legacy setter cannot split home from secrets and terminal policy), and building B's terminal policy
reads B's config: the same fetch, waiting on its own lock forever. Real imports in a fresh interpreter,
as boot runs; the in-process suites stub the credential and cannot see it.
"""
from __future__ import annotations

import sys

from .stub_plane import TOKEN, StubPlane
from .test_remote_cold_boot import _run, _value, child_env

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
        assert _value(_run([sys.executable, "-c", CROSS_PROFILE_READ], child_env(plane, tmp_path, home))) == "ok"
        gets = [r for r in plane.requests if r["method"] == "GET"]
        assert {r["profile"] for r in gets} >= {"b"} and {r["auth"] for r in gets} == {f"Bearer {TOKEN}"}
