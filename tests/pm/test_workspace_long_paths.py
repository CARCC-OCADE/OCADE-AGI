"""Regression for #130242: deep core workspace snapshots must use long-path roots.

The file operations are real on each host.  The wrapper observes which paths
reach the outer copytree call; it does not fake Windows or lower MAX_PATH.
"""

from pathlib import Path
import shutil
import sys
import tomllib

import pytest

from pm import filesystem, workspace

pytestmark = pytest.mark.platforms("windows", "posix")


def test_generation_manifest_survives_deep_workspace_root(tmp_path):
    source = tmp_path / "core"
    source.mkdir()
    original = '[project]\nname="deep-core"\nversion="1"\n[tool.uv]\npackage=false\n'
    (source / "pyproject.toml").write_text(original, encoding="utf-8")
    root = tmp_path / ("generation-" + "a" * 60) / ("workspace-" + "b" * 60)
    workspace._generate_pyproject([], root, source=source, python=Path(sys.executable))
    snapshot = tomllib.loads(filesystem.long_root(root / "pyproject.toml").read_text(encoding="utf-8"))
    assert snapshot["project"] == {"name": "deep-core", "version": "1"}
    assert (source / "pyproject.toml").read_text(encoding="utf-8") == original


@pytest.mark.parametrize("declaration", ["manifest", "virtual", "buildable"])
def test_plugin_member_metadata_survives_deep_generation_root(tmp_path, declaration):
    source = tmp_path / "plugin"
    source.mkdir()
    (source / "plugin.yaml").write_text(
        'name: example\npython_dependencies: ["sample>=1,<2"]\n', encoding="utf-8"
    )
    if declaration != "manifest":
        project = '[project]\nname="example"\ndependencies=["sample>=1,<2"]\n'
        project += ('[tool.uv]\npackage=false\n' if declaration == "virtual" else
                    '[build-system]\nrequires=["setuptools"]\nbuild-backend="setuptools.build_meta"\n')
        (source / "pyproject.toml").write_text(project, encoding="utf-8")
    root = tmp_path / ("generation-" + "a" * 60) / ("workspace-" + "b" * 60)
    assert len(str(root / "plugin-sources" / "example" / "pyproject.toml")) > 260
    member = workspace._workspace_member(source, root, identity=source)
    metadata = tomllib.loads(filesystem.long_root(member / "pyproject.toml").read_text(encoding="utf-8"))
    assert "sample>=1,<2" in metadata["project"]["dependencies"]


def test_core_snapshot_copies_deep_package_through_long_roots(tmp_path, monkeypatch):
    source = tmp_path / "core"
    destination = tmp_path / "installs" / "workspace"
    source.mkdir()
    destination.mkdir(parents=True)
    (source / "pyproject.toml").write_text(
        '[project]\nname = "deep-copy-probe"\nversion = "0.1.0"\n'
        '[tool.setuptools.packages.find]\ninclude = ["plugins"]\n',
        encoding="utf-8",
    )

    relative = (Path("plugins") / "config_backends" / "remote" / "vendor" /
                "conformance" / "config-resolution" / ("a" * 80) /
                ("b" * 80) / "probe.json")
    original = source / relative
    copied = destination / relative
    assert len(str(copied)) > 260  # Windows' real default MAX_PATH, not a reduced limit
    filesystem.long_root(original.parent).mkdir(parents=True)
    filesystem.long_root(original).write_bytes(b'{"copied": true}\n')

    returned_roots = []

    def record_long_root(path):
        rooted = Path(filesystem.long_root(path))
        returned_roots.append(rooted)
        return rooted

    first_copy = []
    real_copytree = shutil.copytree

    def observe_copytree(src, dst, *args, **kwargs):
        if not first_copy:
            first_copy.append((src, dst))
        return real_copytree(src, dst, *args, **kwargs)

    monkeypatch.setattr(workspace, "long_root", record_long_root, raising=False)
    monkeypatch.setattr(workspace.shutil, "copytree", observe_copytree)
    try:
        workspace._copy_core_inputs(source, destination)
        assert filesystem.long_root(copied).read_bytes() == b'{"copied": true}\n'
        assert first_copy
        assert all(any(argument is rooted for rooted in returned_roots)
                   for argument in first_copy[0]), (
            "copytree must receive both extended-length roots, not plain paths"
        )
    finally:
        shutil.rmtree(filesystem.long_root(source / "plugins"), ignore_errors=True)
        shutil.rmtree(filesystem.long_root(destination / "plugins"), ignore_errors=True)
