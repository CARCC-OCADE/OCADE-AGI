"""A real dependency build must keep its interpreter probe usable with a deep cache."""
import json
from pathlib import Path
import subprocess
import sys

from pm import build_environment, lock_project
from tests.pm._fixtures import (
    _wheel,
    build_worker as build_worker,  # noqa: PLC0414 -- expose the existing worker fixture
    client as client,  # noqa: PLC0414 -- expose the worker's required pytest fixture
    isolated_python as isolated_python,  # noqa: PLC0414 -- expose the worker's required pytest fixture
)


def test_public_dependency_build_uses_a_deep_cache(tmp_path, build_worker):
    source = tmp_path / "source"
    wheels = tmp_path / "wheels"
    source.mkdir()
    wheels.mkdir()
    _wheel(wheels, "sample_dep")
    (source / "pyproject.toml").write_text(
        '[project]\nname="deep-cache-probe"\nversion="1"\nrequires-python=">=3.11"\n'
        'dependencies=["sample-dep==1.0"]\n[tool.uv]\npackage=false\nno-index=true\n'
        f'find-links=[{json.dumps(wheels.as_posix())}]\n', encoding="utf-8"
    )
    cache = tmp_path / ("a" * 70) / ("b" * 70) / ("c" * 70)
    assert len(str(cache)) > 260
    lock_project(source=source, explicit=True, offline=True)
    executable = build_environment(
        explicit=True, source=source, python=Path(sys.executable),
        out=tmp_path / "environment", cache=cache, offline=True, no_install_project=True,
    )
    result = subprocess.run(
        [str(executable), "-I", "-c", "import sample_dep; print(sample_dep.__version__)"],
        capture_output=True, text=True, check=True, timeout=60,
    )
    assert result.stdout.strip() == "1.0"
