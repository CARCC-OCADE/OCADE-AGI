"""The first remote config read of a cold process, with the IdP credential.

Provider discovery reads config (the gate on pip-installed provider plugins), and so do some of the
imports the first fetch can trigger. A read of that kind that waits on the fetch's own lock never
ends, so the agent never boots (stage2's ``refresh_dependencies`` hung). These tests run real imports
in a fresh interpreter, as the boot does; the in-process suites stub the credential and cannot see it.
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

# What docker/stage2-hook.sh runs before the gateway starts: refresh_dependencies() first reads the
# plugin selection through pm.workspace (the read that hung), then the CLI reads a value.
STAGE2_SNIPPET = """
import json, os, sys
from pathlib import Path
from pm.recovery import refresh_dependencies  # stage2-hook.sh's import
assert "ocade_cli.auth" not in sys.modules and "ocade_cli.config" not in sys.modules  # cold
from pm.workspace import enabled_member_dirs
enabled_member_dirs()  # refresh_dependencies -> venv_is_current -> expected_stamp reads this first
import providers
if os.environ.get("PROBE_PROVIDER"):  # a $OCADE_HOME provider plugin loads once config is loaded
    assert providers.get_provider_profile("probe-provider") is not None
from ocade_cli.config import load_config
print("RESULT=" + json.dumps(load_config()["display"]["skin"]))
"""


def child_env(plane: StubPlane, tmp_path: Path, home: Path) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k in {"PATH", "LANG", "TZ", "TMPDIR", "PYTHONHASHSEED"}}
    env.update(remote_env(plane), HOME=str(tmp_path), OCADE_HOME=str(home), PYTHONPATH=str(REPO),
               PYTHONDONTWRITEBYTECODE="1")
    return env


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


PROBE_INIT = (
    "from providers import register_provider\n"
    "from providers.base import ProviderProfile\n"
    "register_provider(ProviderProfile(name='probe-provider', base_url='https://probe.test/v1'))\n")


def _install_probe_provider(home: Path, layout: str) -> None:
    """A $OCADE_HOME provider plugin: importing one reads ``plugins.isolation`` from config."""
    plugin = home / "plugins" / ("model-providers/probe" if layout == "model-providers" else "probe")
    plugin.mkdir(parents=True)
    (plugin / "plugin.yaml").write_text("name: probe\nkind: model-provider\nversion: 0.0.1\n")
    (plugin / "__init__.py").write_text(PROBE_INIT)


@pytest.mark.parametrize("layout", [None, "model-providers", "flat"],
                         ids=["no-plugin", "home-provider-plugin", "flat-provider-plugin"])
def test_first_remote_read_completes_cold(tmp_path, layout):
    home = tmp_path / "home"
    home.mkdir()
    if layout:
        _install_probe_provider(home, layout)
    with StubPlane() as plane:
        plane.upper = {"display": {"skin": "ares"}}
        env = {**child_env(plane, tmp_path, home), "PROBE_PROVIDER": "1" if layout else ""}

        assert _value(_run([sys.executable, "-c", STAGE2_SNIPPET], env)) == "ares"
        cli = _run([sys.executable, "-m", "ocade_cli.main", "config", "get", "display.skin"], env)
        assert cli.returncode == 0, cli.stderr[-3000:]
        assert cli.stdout.strip().splitlines()[-1] == "ares"

        gets = [r for r in plane.requests if r["method"] == "GET"]
        assert len(gets) >= 2 and {r["auth"] for r in gets} == {f"Bearer {TOKEN}"}
        assert not (home / "config.yaml").exists()


PLANE_TOKEN_READS_NO_CONFIG = """
import sys, threading
from pathlib import Path
import ocade_cli.config_backend as cb
reads = []
def refuse(*a, **k):
    reads.append(1)
    raise cb.ConfigBackendUnavailable("this test's backend refuses every read")
cb._route = refuse  # every config read, through any backend, now raises
import ocade_cli.auth
if sys.argv[3] == "multiplex":
    from agent.secret_scope import set_multiplex_active
    set_multiplex_active(True)
from plugins.config_backends.remote.credentials import plane_token
out = {}
t = threading.Thread(target=lambda: out.setdefault("token", plane_token(Path(sys.argv[2]))))
t.start(); t.join(30)
assert out.get("token") == sys.argv[1], out
assert reads == [], reads
print("RESULT=" + '"ok"')
"""


@pytest.mark.parametrize("mode", ["single", "multiplex"])
def test_resolving_the_plane_token_reads_no_config(tmp_path, mode):
    """The credential path (cold imports included) must not need the config it is used to fetch:
    under a backend whose every read raises, it succeeds, from an unscoped thread too."""
    home = tmp_path / "home"
    home.mkdir()
    _install_probe_provider(home, "model-providers")  # a $OCADE_HOME provider plugin is not read either
    with StubPlane() as plane:
        env = child_env(plane, tmp_path, home)
        assert _value(_run([sys.executable, "-c", PLANE_TOKEN_READS_NO_CONFIG, TOKEN, str(home), mode], env)) == "ok"
        assert plane.token_requests == 1


CONCURRENT_AUTH_IMPORT = """
import json, os, sys, threading
from pathlib import Path
from plugins.config_backends.remote import client
from plugins.config_backends.remote import get_remote_backend
home = Path(os.environ["OCADE_HOME"])
in_fetch, imported = threading.Event(), threading.Event()
real_request = client.request
waited = {}
def request(method, *args, **kwargs):  # thread A, holding the profile's fetch lock
    in_fetch.set()
    waited["b_done"] = imported.wait(20)
    return real_request(method, *args, **kwargs)
client.request = request
def b():
    in_fetch.wait(20)
    import ocade_cli.auth  # cold, while A holds the fetch lock
    imported.set()
tb = threading.Thread(target=b, daemon=True)
tb.start()
get_remote_backend().version(home)  # thread A: the profile's first read
tb.join(20)
assert waited.get("b_done") and not tb.is_alive(), "the cold auth import waited for the fetch in flight"
from ocade_cli.config import load_config
print("RESULT=" + json.dumps(load_config()["display"]["skin"]))
"""


def test_cold_auth_import_on_another_thread_never_waits_for_the_fetch(tmp_path):
    """Thread A holds a profile's fetch lock; thread B cold-imports ocade_cli.auth. The import
    must not read config (it would wait for A's fetch while A, resolving its own credential, can
    need the import lock B holds)."""
    home = tmp_path / "home"
    home.mkdir()
    with StubPlane() as plane:
        plane.upper = {"display": {"skin": "ares"}}
        assert _value(_run([sys.executable, "-c", CONCURRENT_AUTH_IMPORT], child_env(plane, tmp_path, home))) == "ares"
