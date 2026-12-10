"""Schema backup contract: dry run by default, private bucket only, never overwrite,
DDL and manifest only. The uploader is injected; nothing here reaches the network.
Regression guard for the schema backup script (scripts/supabase/backup_schema.py)."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta, timezone

import pytest

from scripts.supabase import backup_schema as bs

NOW = datetime(2026, 12, 10, 12, 0, 5, tzinfo=UTC)
STAMP = "20261210T120005Z"
PREFIX = f"supabase-schema/{STAMP}/"
DDL = b"CREATE TABLE public.models (id bigint PRIMARY KEY, name text);\n"


class FakeUploader:
    def __init__(self, existing: set[str] | None = None, race_on: str | None = None) -> None:
        self.existing = set(existing or ())
        self.race_on = race_on
        self.heads: list[tuple[str, str]] = []
        self.puts: list[tuple[str, str, bytes, str]] = []

    def exists(self, bucket: str, key: str) -> bool:
        self.heads.append((bucket, key))
        return key in self.existing

    def put_if_absent(self, bucket: str, key: str, body: bytes, content_type: str) -> None:
        if key == self.race_on:
            raise bs.BackupRefused(f"object appeared during upload, refusing to overwrite: {key!r}")
        self.puts.append((bucket, key, body, content_type))


@pytest.fixture
def schema_file(tmp_path):
    path = tmp_path / "supabase-schema.sql"
    path.write_bytes(DDL)
    return path


@pytest.fixture
def no_real_uploader(monkeypatch):
    def boom(*args, **kwargs):
        raise AssertionError("the real R2 uploader must not be constructed in this test")

    monkeypatch.setattr(bs, "R2PrivateUploader", boom)


def _run(argv, *, uploader=None, now=NOW):
    return bs.main(argv, now=now, uploader=uploader)


def test_dry_run_is_the_default_and_prints_keys_without_writing(schema_file, no_real_uploader, capsys):
    uploader = FakeUploader()
    code = _run([str(schema_file)], uploader=uploader)
    out = capsys.readouterr().out
    assert code == 0
    assert f"ocade-private-models/{PREFIX}schema.sql" in out
    assert f"ocade-private-models/{PREFIX}manifest.json" in out
    assert "nothing written" in out
    assert uploader.puts == [] and uploader.heads == []


def test_dry_run_still_refuses_release_bucket(schema_file, no_real_uploader, capsys):
    uploader = FakeUploader()
    code = _run([str(schema_file), "--bucket", "ocade-releases"], uploader=uploader)
    assert code == 2
    assert "release bucket" in capsys.readouterr().err
    assert uploader.puts == [] and uploader.heads == []


def test_upload_refuses_release_bucket_and_writes_nothing(schema_file, no_real_uploader, capsys):
    uploader = FakeUploader()
    code = _run([str(schema_file), "--upload", "--bucket", "ocade-releases"], uploader=uploader)
    assert code == 2
    assert uploader.puts == [] and uploader.heads == []


@pytest.mark.parametrize("bucket", ["ocade-private-models-old", "ocade-releases/x", "", "OCADE-PRIVATE-MODELS"])
def test_upload_refuses_any_other_bucket(schema_file, no_real_uploader, bucket, capsys):
    uploader = FakeUploader()
    assert _run([str(schema_file), "--upload", "--bucket", bucket], uploader=uploader) == 2
    assert uploader.puts == []


def test_upload_writes_only_private_bucket_under_timestamped_prefix(schema_file, no_real_uploader, capsys):
    uploader = FakeUploader()
    assert _run([str(schema_file), "--upload"], uploader=uploader) == 0
    assert [(b, k) for b, k, _, _ in uploader.puts] == [
        ("ocade-private-models", PREFIX + "schema.sql"),
        ("ocade-private-models", PREFIX + "manifest.json"),
    ]
    for bucket, key, _, _ in uploader.puts:
        assert bucket == bs.PRIVATE_BUCKET
        assert key.startswith(PREFIX)
        assert "ocade-releases" not in key


def test_upload_refuses_existing_key_before_writing_anything(schema_file, no_real_uploader, capsys):
    uploader = FakeUploader(existing={PREFIX + "manifest.json"})
    code = _run([str(schema_file), "--upload"], uploader=uploader)
    assert code == 2
    assert "refusing to overwrite" in capsys.readouterr().err
    assert uploader.puts == []


def test_race_on_put_is_refused_not_overwritten(schema_file, no_real_uploader, capsys):
    uploader = FakeUploader(race_on=PREFIX + "schema.sql")
    assert _run([str(schema_file), "--upload"], uploader=uploader) == 2
    assert uploader.puts == []


def test_manifest_matches_the_bytes_written(schema_file, no_real_uploader):
    uploader = FakeUploader()
    assert _run([str(schema_file), "--upload"], uploader=uploader) == 0
    by_key = {key: body for _, key, body, _ in uploader.puts}
    schema_body = by_key[PREFIX + "schema.sql"]
    manifest = json.loads(by_key[PREFIX + "manifest.json"])
    assert schema_body == DDL
    assert manifest["format"] == bs.MANIFEST_FORMAT
    assert manifest["bucket"] == "ocade-private-models"
    assert manifest["prefix"] == PREFIX
    assert manifest["created_at"] == "2026-12-10T12:00:05Z"
    assert manifest["files"] == [
        {
            "name": "schema.sql",
            "key": PREFIX + "schema.sql",
            "sha256": hashlib.sha256(DDL).hexdigest(),
            "size": len(DDL),
        }
    ]


def test_manifest_hash_changes_with_schema_content():
    a = bs.build_manifest(STAMP, bs.PRIVATE_BUCKET, "schema.sql", b"CREATE TABLE a();\n", NOW)
    b = bs.build_manifest(STAMP, bs.PRIVATE_BUCKET, "schema.sql", b"CREATE TABLE b();\n", NOW)
    assert json.loads(a)["files"][0]["sha256"] != json.loads(b)["files"][0]["sha256"]


def test_stamp_is_utc_even_for_other_zones():
    local = datetime(2026, 12, 10, 14, 0, 5, tzinfo=timezone(timedelta(hours=2)))
    assert bs.utc_stamp(local) == STAMP


def test_naive_timestamp_is_rejected():
    with pytest.raises(ValueError):
        bs.utc_stamp(datetime(2026, 12, 10, 12, 0, 5))


@pytest.mark.parametrize(
    "key",
    [
        "supabase-schema/schema.sql",
        f"supabase-schema/{STAMP}/../other.sql",
        f"supabase-schema/{STAMP}/nested/schema.sql",
        f"releases/{STAMP}/schema.sql",
        f"supabase-schema/{STAMP}/payload.sql",
    ],
)
def test_guard_refuses_keys_outside_the_prefix(key):
    with pytest.raises(bs.BackupRefused):
        bs._check_key_in_prefix(key)


def test_object_key_is_inside_the_prefix():
    assert bs.object_key(STAMP, "schema.sql") == PREFIX + "schema.sql"
    with pytest.raises(bs.BackupRefused):
        bs.object_key("latest", "schema.sql")
    with pytest.raises(bs.BackupRefused):
        bs.object_key(STAMP, "service-key.txt")


@pytest.mark.parametrize(
    "payload",
    [
        b"CREATE TABLE t(id int);\nCOPY public.t (id) FROM stdin;\n1\n\\.\n",
        b"INSERT INTO public.t (id) VALUES (1);\n",
        b"-- key eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.abcdefghijk\n",
        b"-- sb_secret_abcdef123456\n",
        b"-- postgres://postgres:hunter2@db.example.supabase.co:5432/postgres\n",
    ],
)
def test_data_rows_and_credentials_are_refused_with_no_writes(tmp_path, no_real_uploader, payload, capsys):
    path = tmp_path / "dump.sql"
    path.write_bytes(payload)
    uploader = FakeUploader()
    assert _run([str(path), "--upload"], uploader=uploader) == 2
    assert uploader.puts == []


def test_non_utf8_input_is_refused(tmp_path, no_real_uploader):
    path = tmp_path / "dump.sql"
    path.write_bytes(b"\xff\xfe\x00CREATE TABLE t();")
    assert _run([str(path), "--upload"], uploader=FakeUploader()) == 2


def test_dry_run_needs_no_r2_credentials(schema_file, monkeypatch, capsys):
    for name in ("CLOUDFLARE_R2_ACCESS_KEY_ID", "CLOUDFLARE_R2_SECRET_ACCESS_KEY", "CLOUDFLARE_R2_ACCOUNT_ID"):
        monkeypatch.delenv(name, raising=False)
    assert _run([str(schema_file)]) == 0
