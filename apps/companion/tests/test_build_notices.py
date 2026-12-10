"""The build writes the LGPL licence texts and SOURCE-OFFER.txt. Nothing is built: PyInstaller is never run.

The LGPL packages are real ``dist-info`` folders on a temporary ``sys.path``, so the lookup is the one
the build uses. Packages that are not installed are simply absent, as they would be on a build machine.
"""

import importlib.metadata
import importlib.util
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def _load_build():
    spec = importlib.util.spec_from_file_location("companion_build_notices", ROOT / "build.py")
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


build = _load_build()


def _install_fake_distribution(site: Path, name: str, version: str, licence: str, texts: dict[str, str]) -> None:
    dist_info = site / f"{name}-{version}.dist-info"
    dist_info.mkdir(parents=True)
    (dist_info / "METADATA").write_text(
        f"Metadata-Version: 2.1\nName: {name}\nVersion: {version}\nLicense: {licence}\n", encoding="utf-8")
    for filename, text in texts.items():
        (dist_info / filename).write_text(text, encoding="utf-8")
    rows = [f"{name}-{version}.dist-info/{filename},," for filename in (*texts, "METADATA")]
    (dist_info / "RECORD").write_text("\n".join(rows) + "\n", encoding="utf-8")


def _forbid_subprocess(*_args, **_kwargs):
    raise AssertionError("a dry run must not start a process")


def test_a_dry_run_writes_the_lgpl_texts_and_the_source_offer(tmp_path, monkeypatch, capsys):
    site = tmp_path / "site"
    _install_fake_distribution(site, "pystray", "0.19.5", "LGPLv3",
                              {"COPYING": "pystray licence text", "COPYING.LGPL": "pystray LGPL text"})
    monkeypatch.syspath_prepend(str(site))
    monkeypatch.setattr(build.subprocess, "run", _forbid_subprocess)
    out = tmp_path / "out"

    assert build.main(["--dry-run", "--out-dir", str(out)]) == 0

    assert "PyInstaller" in capsys.readouterr().out
    assert (out / "licenses" / "pystray-0.19.5-COPYING").read_text(encoding="utf-8") == "pystray licence text"
    assert (out / "licenses" / "pystray-0.19.5-COPYING.LGPL").read_text(encoding="utf-8") == "pystray LGPL text"
    offer = (out / build.SOURCE_OFFER_NAME).read_text(encoding="utf-8")
    assert "pystray 0.19.5" in offer and "licence: LGPLv3" in offer
    assert build.LGPL_UPSTREAM["pystray"] in offer
    assert build.SOURCE_REPO_URL in offer


def test_an_lgpl_package_without_a_licence_file_fails_the_build(tmp_path, monkeypatch, capsys):
    site = tmp_path / "site"
    _install_fake_distribution(site, "pystray", "0.19.5", "LGPLv3", {})
    monkeypatch.syspath_prepend(str(site))
    out = tmp_path / "out"

    assert build.main(["--dry-run", "--out-dir", str(out)]) == 1

    assert "no licence file" in capsys.readouterr().err
    assert not (out / build.SOURCE_OFFER_NAME).exists()


def test_packages_that_are_not_installed_are_not_bundled(tmp_path):
    def absent(name: str):
        raise importlib.metadata.PackageNotFoundError(name)

    written = build.write_notices(tmp_path, lookup=absent)

    assert written == [tmp_path / build.SOURCE_OFFER_NAME]
    assert not (tmp_path / build.LICENCE_DIR_NAME).exists()
    assert "Source offer for the OCADE companion" in (tmp_path / build.SOURCE_OFFER_NAME).read_text(encoding="utf-8")


def test_a_successful_build_writes_the_notices_next_to_the_executable(tmp_path, monkeypatch):
    site = tmp_path / "site"
    _install_fake_distribution(site, "pystray", "0.19.5", "LGPLv3", {"COPYING": "pystray licence text"})
    monkeypatch.syspath_prepend(str(site))
    monkeypatch.setattr(build.importlib.util, "find_spec", lambda name: object())
    calls: list[list[str]] = []

    def fake_build(cmd, **_kwargs):
        calls.append(cmd)
        return subprocess.CompletedProcess(cmd, 0)

    monkeypatch.setattr(build.subprocess, "run", fake_build)
    out = tmp_path / "out"

    assert build.main(["--out-dir", str(out)]) == 0

    assert calls and calls[0][calls[0].index("--distpath") + 1] == str(out)
    assert (out / "licenses" / "pystray-0.19.5-COPYING").exists()
    assert (out / build.SOURCE_OFFER_NAME).exists()


@pytest.mark.parametrize("returncode", [1, 2])
def test_a_failed_build_writes_no_notices(tmp_path, monkeypatch, returncode):
    monkeypatch.setattr(build.importlib.util, "find_spec", lambda name: object())
    monkeypatch.setattr(build.subprocess, "run",
                        lambda cmd, **_kwargs: subprocess.CompletedProcess(cmd, returncode))
    out = tmp_path / "out"

    assert build.main(["--out-dir", str(out)]) == returncode

    assert not (out / build.SOURCE_OFFER_NAME).exists()
