"""scripts/ci/check_exec_bits.py on real temp git repos: the index mode of an entry point decides."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts" / "ci" / "check_exec_bits.py"


def _env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    return env


def _git(repo: Path, *args: str) -> None:
    proc = subprocess.run(["git", *args], cwd=repo, env=_env(), capture_output=True, timeout=60,
                          check=False)
    assert proc.returncode == 0, (args, proc.stderr)


def _add(repo: Path, rel: str, content: str, mode: int) -> None:
    path = repo / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    path.chmod(mode)
    _git(repo, "add", "--", rel)


def _run(repo: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run([sys.executable, str(SCRIPT), "--root", str(repo)], capture_output=True,
                          text=True, encoding="utf-8", env=_env(), timeout=120, check=False)


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    root = tmp_path / "repo"
    root.mkdir()
    _git(root, "init", "-q", "-b", "main")
    return root


@pytest.mark.platforms("posix")
def test_shell_script_recorded_without_exec_bit_fails(repo: Path) -> None:
    _add(repo, "scripts/build.sh", "#!/usr/bin/env bash\necho build\n", 0o644)

    proc = _run(repo)

    assert proc.returncode == 1, proc.stdout + proc.stderr
    assert "scripts/build.sh: index mode 100644" in proc.stdout


@pytest.mark.platforms("posix")
def test_shell_script_recorded_with_exec_bit_passes(repo: Path) -> None:
    _add(repo, "scripts/build.sh", "#!/usr/bin/env bash\necho build\n", 0o755)

    proc = _run(repo)

    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "Exec-bit check: 0 violation(s)" in proc.stdout


@pytest.mark.platforms("posix")
def test_shebang_file_without_exec_bit_fails_wherever_it_lives(repo: Path) -> None:
    _add(repo, "tools/helper.py", "#!/usr/bin/env python3\nprint('hi')\n", 0o644)

    proc = _run(repo)

    assert proc.returncode == 1, proc.stdout + proc.stderr
    assert "tools/helper.py: index mode 100644" in proc.stdout


@pytest.mark.platforms("posix")
def test_plain_non_script_file_without_exec_bit_is_not_judged(repo: Path) -> None:
    _add(repo, "docs/notes.txt", "plain text, no shebang\n", 0o644)

    proc = _run(repo)

    assert proc.returncode == 0, proc.stdout + proc.stderr
