# tests/scripts/test_release_companion_publish.py — behaviour contracts for the additive companion
# uploader in scripts/releases/companion_publish.py. Every test runs in dry-run (or planning) mode:
# the only transport is a fake HEAD fetcher, and the real signer and connection are patched to fail
# if reached, so a test that accidentally writes or touches the network fails loudly.

from __future__ import annotations

import hashlib
import json
from urllib.parse import unquote, urlsplit

import pytest

from scripts.releases import companion_publish, r2
from scripts.releases.companion_publish import build_plan, main, target_key

VERSION = "0.1.0"
PREFIX = f"releases/companion/{VERSION}/"
MANIFEST_KEY = PREFIX + "manifest.json"


class FakeBucket:
    """Answers HEAD from a set of existing keys and records every method it is asked to send."""

    def __init__(self, existing=()):
        self.existing = set(existing)
        self.methods: list[str] = []

    def __call__(self, *, method, url, **_kwargs):
        self.methods.append(method)
        if method != "HEAD":
            raise AssertionError(f"dry-run tests must only send HEAD, got {method}")
        key = unquote(urlsplit(url).path).split("/", 2)[2]
        if key in self.existing:
            return r2.Response(200, [("content-length", "1")], b"")
        return r2.Response(404, [], b"")


@pytest.fixture
def offline(monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_R2_ACCESS_KEY_ID", "test-access-key")
    monkeypatch.setenv("CLOUDFLARE_R2_SECRET_ACCESS_KEY", "test-secret-key")
    monkeypatch.setenv("CLOUDFLARE_R2_ACCOUNT_ID", "0123456789abcdef")
    monkeypatch.setenv("CLOUDFLARE_R2_BUCKET", "test-releases")
    monkeypatch.delenv("R2_DISPOSABLE_RUN", raising=False)

    def no_transport(*_args, **_kwargs):
        raise AssertionError("companion publish tests must not reach the network")

    monkeypatch.setattr(r2, "signed_request", no_transport)
    monkeypatch.setattr(r2, "_connection", no_transport)
    return FakeBucket


def _installers(tmp_path):
    linux = tmp_path / "ocade-companion-linux-x64"
    linux.write_bytes(b"linux-installer-bytes")
    windows = tmp_path / "ocade-companion-win-x64.exe"
    windows.write_bytes(b"windows-installer-bytes")
    return [linux, windows]


def _argv(files, *extra):
    flags = []
    for path in files:
        flags += ["--file", str(path)]
    return ["--version", VERSION, *flags, *extra]


def test_dry_run_is_the_default_and_lists_every_target_key(offline, tmp_path, capsys):
    files = _installers(tmp_path)
    bucket = offline()

    code = main(_argv(files), fetcher=bucket)

    out = capsys.readouterr().out
    assert code == 0
    for path in files:
        assert f"{PREFIX}{path.name}" in out
    assert MANIFEST_KEY in out
    assert "nothing written" in out
    assert bucket.methods == ["HEAD", "HEAD", "HEAD"]


def test_manifest_records_size_and_sha256_of_every_file_and_is_uploaded_last(tmp_path):
    files = _installers(tmp_path)

    uploads = build_plan(VERSION, files)

    assert [upload.key for upload in uploads] == [PREFIX + path.name for path in files] + [MANIFEST_KEY]
    manifest = json.loads(uploads[-1].payload)
    assert manifest["version"] == VERSION
    for entry, path in zip(manifest["files"], files):
        assert entry["name"] == path.name
        assert entry["key"] == PREFIX + path.name
        assert entry["size"] == path.stat().st_size
        assert entry["sha256"] == hashlib.sha256(path.read_bytes()).hexdigest()


def test_existing_key_is_refused_and_nothing_is_uploaded(offline, tmp_path, capsys):
    files = _installers(tmp_path)
    bucket = offline(existing=[PREFIX + files[1].name])

    code = main(_argv(files), fetcher=bucket)

    captured = capsys.readouterr()
    assert code == 1
    assert f"{PREFIX}{files[1].name}" in captured.out
    assert "[EXISTS, refused]" in captured.out
    assert "nothing uploaded" in captured.err
    assert set(bucket.methods) == {"HEAD"}


def test_allow_overwrite_marks_the_existing_key_as_overwrite_and_still_writes_nothing_in_dry_run(
        offline, tmp_path, capsys):
    files = _installers(tmp_path)
    bucket = offline(existing=[PREFIX + files[0].name])

    code = main(_argv(files, "--allow-overwrite"), fetcher=bucket)

    out = capsys.readouterr().out
    assert code == 0
    assert "[EXISTS, will overwrite]" in out
    assert "nothing written" in out
    assert set(bucket.methods) == {"HEAD"}


@pytest.mark.parametrize("version", [
    "../stable",
    "0.1.0/../../stable",
    "0.1.0/x",
    "v0.1.0",
    "0.1",
    "0.1.0+canary.20260101T000000Z",
])
def test_version_that_could_leave_the_companion_prefix_is_rejected(offline, tmp_path, version):
    files = _installers(tmp_path)
    with pytest.raises(ValueError):
        build_plan(version, files)
    bucket = offline()

    code = main(["--version", version, *[arg for p in files for arg in ("--file", str(p))]],
                fetcher=bucket)

    assert code == 2
    assert bucket.methods == []


@pytest.mark.parametrize("name", ["../stable.exe", "nested/companion.exe", "..", "."])
def test_filename_that_could_leave_the_version_directory_is_rejected(name):
    with pytest.raises(ValueError):
        target_key(VERSION, name)


def test_target_key_stays_under_the_companion_version_prefix():
    assert target_key(VERSION, "ocade-companion.exe") == PREFIX + "ocade-companion.exe"


def test_manifest_name_and_duplicate_names_are_rejected(tmp_path):
    first = tmp_path / "a" / "ocade-companion.exe"
    second = tmp_path / "b" / "ocade-companion.exe"
    for path in (first, second):
        path.parent.mkdir()
        path.write_bytes(b"x")
    manifest_input = tmp_path / "manifest.json"
    manifest_input.write_bytes(b"{}")

    with pytest.raises(ValueError, match="share a filename"):
        build_plan(VERSION, [first, second])
    with pytest.raises(ValueError, match="manifest.json"):
        build_plan(VERSION, [manifest_input])
