"""Login shells in the image keep Ocade' own dirs on PATH.

Debian's ``/etc/profile`` resets PATH for every login shell, so without
``/etc/profile.d/ocade.sh`` a ``bash -l`` (``docker exec <c> bash -l``, ssh, the
terminal tool's background ``bash -lic``) lost ``/opt/ocade/bin`` and bare
``ocade`` exited 127 (#56634).
"""
from __future__ import annotations

import subprocess


def test_login_shell_resolves_ocade_to_the_image_shim(built_image: str) -> None:
    r = subprocess.run(
        ["docker", "run", "--rm", "-u", "ocade", "--entrypoint", "bash", built_image,
         "-lc", 'echo "ocade=$(command -v ocade)"; echo "path=$PATH"'],
        capture_output=True, text=True, timeout=60, check=False,
    )
    assert r.returncode == 0, r.stderr
    lines = dict(line.split("=", 1) for line in r.stdout.splitlines() if "=" in line)
    assert lines["ocade"] == "/opt/ocade/bin/ocade"
    entries = lines["path"].split(":")
    assert entries.index("/opt/ocade/bin") < entries.index("/opt/ocade/.venv/bin")
    assert entries.count("/opt/ocade/bin") == 1
