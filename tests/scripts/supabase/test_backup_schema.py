"""scripts/supabase/backup_schema.py: dry-run makes no connection or write, and uploads never overwrite.

The R2 client is replaced with a fake that records calls, and pg_dump is a stub script
that logs its argv and environment. No test touches a database or the network.
"""

from __future__ import annotations

import importlib.util
import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "supabase" / "backup_schema.py"
NOW = datetime(2026, 12, 9, 11, 5, 18, tzinfo=UTC)
STAMP = "20261209T110518Z"
DSN_PASSWORD = "Pw-Secret-XYZ-123"
DSN = f"postgresql://svc_backup:{DSN_PASSWORD}@db.example-project.supabase.co:5432/postgres?sslmode=require"
R2_ENV = {
    "R2_ENDPOINT_URL": "https://acct-9f8e7d.r2.cloudflarestorage.com",
    "R2_ACCESS_KEY_ID": "AKIA-R2-TEST-KEY",
    "R2_SECRET_ACCESS_KEY": "R2-SECRET-TEST-VALUE",
}


def _load():
    spec = importlib.util.spec_from_file_location("backup_schema", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["backup_schema"] = mod
    spec.loader.exec_module(mod)
    return mod


backup = _load()


class FakeStore:
    def __init__(self, exists: bool = False, put_ok: bool = True) -> None:
        self._exists = exists
        self._put_ok = put_ok
        self.heads: list[str] = []
        self.puts: list[tuple[str, bytes]] = []

    def exists(self, key: str) -> bool:
        self.heads.append(key)
        return self._exists

    def put_if_absent(self, key: str, body: bytes) -> bool:
        self.puts.append((key, body))
        return self._put_ok


def _fake_pg_dump(tmp_path: Path) -> tuple[Path, Path]:
    """Stub pg_dump: logs argv and PG* env to a file, prints a fixed DDL body."""
    log = tmp_path / "pg_dump_calls.json"
    script = tmp_path / "fake_pg_dump"
    script.write_text(
        f"#!{sys.executable}\n"
        "import json, os, sys\n"
        f"log = {str(log)!r}\n"
        "with open(log, 'w') as f:\n"
        "    json.dump({'argv': sys.argv[1:], 'env': {k: v for k, v in os.environ.items() if k.startswith('PG')}}, f)\n"
        "sys.stdout.write('CREATE TABLE public.t (id int);\\n')\n",
        encoding="utf-8",
    )
    script.chmod(0o755)
    return script, log


posix_only = pytest.mark.skipif(sys.platform == "win32", reason="stub pg_dump is a POSIX shebang script")


def test_dry_run_prints_plan_without_connecting_or_writing(tmp_path):
    """Subprocess dry-run: no pg_dump, no network (proxy points at a dead port), no output directory."""
    pg_dump, log = _fake_pg_dump(tmp_path)
    out_dir = tmp_path / "out"
    env = {
        "PATH": os.environ.get("PATH", ""),
        "SUPABASE_DB_URL": DSN,
        "HTTPS_PROXY": "http://127.0.0.1:9",
        "HTTP_PROXY": "http://127.0.0.1:9",
        **R2_ENV,
    }
    result = subprocess.run(
        [sys.executable, str(SCRIPT), "--dry-run", "--upload", "--out-dir", str(out_dir), "--pg-dump", str(pg_dump)],
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    assert result.returncode == 0, result.stderr
    assert "would run" in result.stdout
    assert "would PUT ocade-private-models/supabase-schema/" in result.stdout
    assert "would HEAD ocade-private-models/supabase-schema/" in result.stdout
    assert not log.exists(), "dry-run must not run pg_dump"
    assert not out_dir.exists(), "dry-run must not create the output directory"
    combined = result.stdout + result.stderr
    for secret in (DSN_PASSWORD, "svc_backup", "db.example-project", "acct-9f8e7d", "R2-SECRET-TEST-VALUE", "AKIA-R2"):
        assert secret not in combined


def test_dry_run_reports_malformed_uri_without_echoing_it(tmp_path, capsys):
    rc = backup.main(
        ["--dry-run", "--out-dir", str(tmp_path)],
        environ={"SUPABASE_DB_URL": "mysql://user:hunter2@host/db"},
        store=FakeStore(),
    )
    out = capsys.readouterr().out
    assert rc == 0
    assert "must look like" in out
    assert "hunter2" not in out
    assert "mysql://" not in out


def test_refuses_upload_when_key_already_exists(tmp_path, capsys):
    pg_dump, log = _fake_pg_dump(tmp_path)
    store = FakeStore(exists=True)
    out_dir = tmp_path / "out"
    rc = backup.main(
        ["--upload", "--out-dir", str(out_dir), "--pg-dump", str(pg_dump)],
        environ={"SUPABASE_DB_URL": DSN, **R2_ENV},
        store=store,
        now=NOW,
    )
    assert rc == 2
    assert store.puts == [], "an existing key must never be written"
    assert not log.exists(), "the dump must not run when the key is already taken"
    assert not (out_dir / f"supabase-schema-{STAMP}.sql").exists()
    assert "already exists" in capsys.readouterr().err


@posix_only
def test_upload_is_create_only_and_refused_when_key_appears_mid_dump(tmp_path, capsys):
    """If R2 answers 412 at PUT time (a racing writer), the run fails and the local dump is kept."""
    pg_dump, _ = _fake_pg_dump(tmp_path)
    store = FakeStore(exists=False, put_ok=False)
    out_dir = tmp_path / "out"
    rc = backup.main(
        ["--upload", "--out-dir", str(out_dir), "--pg-dump", str(pg_dump)],
        environ={"SUPABASE_DB_URL": DSN, **R2_ENV},
        store=store,
        now=NOW,
    )
    assert rc == 1
    assert len(store.puts) == 1
    local = out_dir / f"supabase-schema-{STAMP}.sql"
    assert local.read_text() == "CREATE TABLE public.t (id int);\n"
    assert "refusing to overwrite" in capsys.readouterr().err


@posix_only
def test_successful_upload_uses_new_key_and_uploads_the_dump(tmp_path):
    pg_dump, _ = _fake_pg_dump(tmp_path)
    store = FakeStore(exists=False, put_ok=True)
    out_dir = tmp_path / "out"
    rc = backup.main(
        ["--upload", "--out-dir", str(out_dir), "--pg-dump", str(pg_dump)],
        environ={"SUPABASE_DB_URL": DSN, **R2_ENV},
        store=store,
        now=NOW,
    )
    assert rc == 0
    assert store.heads == [f"supabase-schema/supabase-schema-{STAMP}.sql"]
    assert len(store.puts) == 1
    key, body = store.puts[0]
    assert re.fullmatch(r"supabase-schema/supabase-schema-\d{8}T\d{6}Z\.sql", key)
    assert body == b"CREATE TABLE public.t (id int);\n"


@posix_only
def test_local_dump_is_never_replaced(tmp_path):
    pg_dump, log = _fake_pg_dump(tmp_path)
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    existing = out_dir / f"supabase-schema-{STAMP}.sql"
    existing.write_text("previous backup, keep me\n")
    rc = backup.main(
        ["--out-dir", str(out_dir), "--pg-dump", str(pg_dump)],
        environ={"SUPABASE_DB_URL": DSN},
        now=NOW,
    )
    assert rc == 1
    assert existing.read_text() == "previous backup, keep me\n"
    assert not log.exists(), "the exclusive create fails before pg_dump starts"


@posix_only
def test_pg_dump_gets_password_in_environment_not_argv(tmp_path):
    pg_dump, log = _fake_pg_dump(tmp_path)
    rc = backup.main(
        ["--out-dir", str(tmp_path / "out"), "--pg-dump", str(pg_dump)],
        environ={"SUPABASE_DB_URL": DSN, "SUPABASE_SERVICE_ROLE_KEY": "must-not-leak"},
        now=NOW,
    )
    assert rc == 0
    call = json.loads(log.read_text())
    assert DSN_PASSWORD not in " ".join(call["argv"])
    assert call["argv"] == ["--schema-only", "--no-owner", "--no-privileges"]
    assert call["env"]["PGPASSWORD"] == DSN_PASSWORD
    assert call["env"]["PGHOST"] == "db.example-project.supabase.co"
    assert call["env"]["PGPORT"] == "5432"
    assert call["env"]["PGSSLMODE"] == "require"


def test_missing_database_url_fails_before_pg_dump(tmp_path, capsys):
    rc = backup.main(["--out-dir", str(tmp_path)], environ={}, now=NOW)
    assert rc == 2
    assert "SUPABASE_DB_URL is not set" in capsys.readouterr().err
    assert not tmp_path.joinpath(f"supabase-schema-{STAMP}.sql").exists()


def test_bad_uri_error_does_not_echo_the_input():
    with pytest.raises(backup.ConfigError) as info:
        backup.dsn_to_pg_env("postgresql://svc:leaky-pw@[::bad")
    assert "leaky-pw" not in str(info.value)


def test_sigv4_matches_aws_documented_example():
    """AWS 'Signature Version 4 signing process' example (IAM ListUsers)."""
    auth = backup.sigv4_authorization(
        method="GET",
        canonical_path="/",
        canonical_query="Action=ListUsers&Version=2010-05-08",
        headers={
            "content-type": "application/x-www-form-urlencoded; charset=utf-8",
            "host": "iam.amazonaws.com",
            "x-amz-date": "20150830T123600Z",
        },
        payload_sha256=hashlib.sha256(b"").hexdigest(),
        amz_date="20150830T123600Z",
        access_key_id="AKIDEXAMPLE",
        secret_access_key="wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
        region="us-east-1",
        service="iam",
    )
    assert auth == (
        "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, "
        "SignedHeaders=content-type;host;x-amz-date, "
        "Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7"
    )
