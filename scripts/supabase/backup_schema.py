#!/usr/bin/env python3
"""Dump the Supabase schema (DDL only) to a local file, and optionally upload it to R2.

    SUPABASE_DB_URL=postgresql://... scripts/supabase/backup_schema.py --out-dir DIR
    scripts/supabase/backup_schema.py --dry-run --upload --out-dir DIR

Environment (secrets only, never printed):
  SUPABASE_DB_URL        postgres URI; use a read-only role
  R2_ENDPOINT_URL        https://<account-id>.r2.cloudflarestorage.com   (--upload)
  R2_ACCESS_KEY_ID       R2 S3 API token key id                          (--upload)
  R2_SECRET_ACCESS_KEY   R2 S3 API token secret                          (--upload)

Safety:
  * The URI is split into libpq PG* variables and passed to pg_dump through its
    environment, so the password never appears in argv (visible to ps).
  * Local dumps are created exclusively. An existing file is never replaced.
  * Upload is additive. The key is checked with HEAD before the dump, and the PUT
    carries If-None-Match: *, so R2 answers 412 if the key appeared in the meantime.
    Nothing is deleted or overwritten.
  * --dry-run prints the planned actions. It opens no database connection, makes no
    network call and writes no file.

pg_dump must not be older than the server. Production runs PostgreSQL 17, so point
--pg-dump at a 17 binary when the default pg_dump is older.
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Mapping, Protocol, Sequence

BUCKET = "ocade-private-models"
KEY_PREFIX = "supabase-schema/"
PG_DUMP_ARGS = ("--schema-only", "--no-owner", "--no-privileges")
PG_DUMP_TIMEOUT_SECONDS = 1800
# Only these inherited variables reach pg_dump; the Supabase and R2 secrets do not.
PG_DUMP_INHERITED_ENV = ("PATH", "LANG", "LC_ALL")
R2_ENV_NAMES = ("R2_ENDPOINT_URL", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
_PG_SCHEMES = ("postgres", "postgresql")


class ConfigError(Exception):
    """A configuration problem. The message never contains a secret value."""


class R2Store(Protocol):
    def exists(self, key: str) -> bool: ...

    def put_if_absent(self, key: str, body: bytes) -> bool: ...


def dsn_to_pg_env(dsn: str) -> dict[str, str]:
    """Split a postgres URI into libpq PG* variables. Errors never echo the input."""
    try:
        parts = urllib.parse.urlsplit(dsn)
        port = parts.port
    except ValueError:
        raise ConfigError("SUPABASE_DB_URL is not a valid postgres URI") from None
    if parts.scheme not in _PG_SCHEMES or not (parts.hostname and parts.username and parts.password):
        raise ConfigError("SUPABASE_DB_URL must look like postgresql://user:password@host:port/dbname")
    env = {
        "PGHOST": parts.hostname or "",
        "PGUSER": urllib.parse.unquote(parts.username or ""),
        "PGPASSWORD": urllib.parse.unquote(parts.password or ""),
        "PGDATABASE": parts.path.lstrip("/") or "postgres",
    }
    if port is not None:
        env["PGPORT"] = str(port)
    sslmode = urllib.parse.parse_qs(parts.query).get("sslmode")
    if sslmode:
        env["PGSSLMODE"] = sslmode[-1]
    return env


def dump_schema(pg_dump: str, pg_env: Mapping[str, str], out_path: Path, environ: Mapping[str, str]) -> None:
    """Write the DDL to out_path. Fails if out_path exists; a failed dump leaves nothing behind."""
    child_env = {k: environ[k] for k in PG_DUMP_INHERITED_ENV if k in environ}
    child_env.update(pg_env)
    handle = out_path.open("xb")  # FileExistsError if present: never clobber a dump
    succeeded = False
    try:
        subprocess.run(
            [pg_dump, *PG_DUMP_ARGS],
            env=child_env,
            stdin=subprocess.DEVNULL,
            stdout=handle,
            check=True,
            timeout=PG_DUMP_TIMEOUT_SECONDS,
        )
        succeeded = True
    finally:
        handle.close()
        if not succeeded:
            out_path.unlink(missing_ok=True)


def _hmac(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode(), hashlib.sha256).digest()


def sigv4_authorization(
    *,
    method: str,
    canonical_path: str,
    canonical_query: str,
    headers: Mapping[str, str],
    payload_sha256: str,
    amz_date: str,
    access_key_id: str,
    secret_access_key: str,
    region: str,
    service: str,
) -> str:
    """AWS Signature Version 4 Authorization header. `headers` lists every header to sign, lowercase names."""
    signed = {name.lower(): value.strip() for name, value in headers.items()}
    names = sorted(signed)
    signed_headers = ";".join(names)
    canonical_request = "\n".join(
        [
            method,
            canonical_path,
            canonical_query,
            "".join(f"{name}:{signed[name]}\n" for name in names),
            signed_headers,
            payload_sha256,
        ]
    )
    date = amz_date[:8]
    scope = f"{date}/{region}/{service}/aws4_request"
    string_to_sign = "\n".join(
        ["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical_request.encode()).hexdigest()]
    )
    key = _hmac(("AWS4" + secret_access_key).encode(), date)
    for part in (region, service, "aws4_request"):
        key = _hmac(key, part)
    signature = hmac.new(key, string_to_sign.encode(), hashlib.sha256).hexdigest()
    return (
        f"AWS4-HMAC-SHA256 Credential={access_key_id}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )


@dataclass(frozen=True)
class R2Config:
    endpoint: str
    access_key_id: str
    secret_access_key: str


class R2Client:
    """Minimal S3-API client for R2, standard library only. Path-style addressing in one bucket."""

    def __init__(self, cfg: R2Config, bucket: str = BUCKET) -> None:
        parsed = urllib.parse.urlsplit(cfg.endpoint)
        if parsed.scheme != "https" or not parsed.hostname:
            raise ConfigError("R2_ENDPOINT_URL must be an https URL")
        self._cfg = cfg
        self._bucket = bucket
        self._host = parsed.netloc

    def _request(self, method: str, key: str, body: bytes, extra: Mapping[str, str]) -> int:
        path = f"/{self._bucket}/{key}"
        amz_date = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        payload_sha256 = hashlib.sha256(body).hexdigest()
        headers = {"host": self._host, "x-amz-content-sha256": payload_sha256, "x-amz-date": amz_date, **extra}
        authorization = sigv4_authorization(
            method=method,
            canonical_path=urllib.parse.quote(path, safe="/-_.~"),
            canonical_query="",
            headers=headers,
            payload_sha256=payload_sha256,
            amz_date=amz_date,
            access_key_id=self._cfg.access_key_id,
            secret_access_key=self._cfg.secret_access_key,
            region="auto",
            service="s3",
        )
        send = {k: v for k, v in headers.items() if k != "host"}
        send["Authorization"] = authorization
        request = urllib.request.Request(
            f"https://{self._host}{urllib.parse.quote(path, safe='/-_.~')}",
            data=body if method == "PUT" else None,
            method=method,
            headers=send,
        )
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return response.status
        except urllib.error.HTTPError as err:
            return err.code

    def exists(self, key: str) -> bool:
        status = self._request("HEAD", key, b"", {})
        if status == 404:
            return False
        if status == 200:
            return True
        raise RuntimeError(f"R2 HEAD returned HTTP {status}; cannot tell whether the key exists")

    def put_if_absent(self, key: str, body: bytes) -> bool:
        status = self._request("PUT", key, body, {"content-type": "application/sql", "if-none-match": "*"})
        if status == 200:
            return True
        if status == 412:
            return False
        raise RuntimeError(f"R2 PUT returned HTTP {status}")


def _require(environ: Mapping[str, str], name: str) -> str:
    value = environ.get(name, "")
    if not value:
        raise ConfigError(f"{name} is not set")
    return value


def _r2_client(environ: Mapping[str, str]) -> R2Client:
    cfg = R2Config(
        endpoint=_require(environ, "R2_ENDPOINT_URL"),
        access_key_id=_require(environ, "R2_ACCESS_KEY_ID"),
        secret_access_key=_require(environ, "R2_SECRET_ACCESS_KEY"),
    )
    return R2Client(cfg)


def _parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out-dir", type=Path, required=True, help="directory for the timestamped dump")
    parser.add_argument("--upload", action="store_true", help="also upload to R2 as a new object")
    parser.add_argument("--dry-run", action="store_true", help="print the planned actions; no connections")
    parser.add_argument("--pg-dump", default="pg_dump", help="pg_dump binary to run (default: first on PATH)")
    return parser.parse_args(argv)


def _dry_run(args: argparse.Namespace, environ: Mapping[str, str], local: Path, key: str) -> int:
    print("[dry-run] no database connection, no network call, no file written")
    dsn = environ.get("SUPABASE_DB_URL", "")
    if not dsn:
        print("[dry-run] SUPABASE_DB_URL: NOT SET")
    else:
        try:
            dsn_to_pg_env(dsn)
            print("[dry-run] SUPABASE_DB_URL: set, parses as a postgres URI (value not printed)")
        except ConfigError as exc:
            print(f"[dry-run] SUPABASE_DB_URL: set, but {exc} (value not printed)")
    print(f"[dry-run] would run: {args.pg_dump} {' '.join(PG_DUMP_ARGS)} (connection via PG* environment)")
    print(f"[dry-run] would create {local} exclusively; an existing file is an error")
    if args.upload:
        for name in R2_ENV_NAMES:
            print(f"[dry-run] {name}: {'set' if environ.get(name) else 'NOT SET'} (value not printed)")
        print(f"[dry-run] would HEAD {BUCKET}/{key} and refuse if it exists")
        print(f"[dry-run] would PUT {BUCKET}/{key} with If-None-Match: * (create-only)")
    return 0


def run_backup(
    args: argparse.Namespace,
    environ: Mapping[str, str],
    store: R2Store | None,
    now: datetime,
) -> int:
    stamp = now.strftime("%Y%m%dT%H%M%SZ")
    name = f"supabase-schema-{stamp}.sql"
    key = KEY_PREFIX + name
    local = args.out_dir / name
    if args.dry_run:
        return _dry_run(args, environ, local, key)
    pg_env = dsn_to_pg_env(_require(environ, "SUPABASE_DB_URL"))
    if args.upload:
        store = store or _r2_client(environ)
        if store.exists(key):
            raise ConfigError(f"refusing to upload: {BUCKET}/{key} already exists")
    args.out_dir.mkdir(parents=True, exist_ok=True)
    dump_schema(args.pg_dump, pg_env, local, environ)
    print(f"wrote {local}")
    if not args.upload:
        return 0
    body = local.read_bytes()
    if not store.put_if_absent(key, body):
        raise RuntimeError(f"refusing to overwrite: {BUCKET}/{key} appeared during the dump; local copy kept at {local}")
    print(f"uploaded {BUCKET}/{key} ({len(body)} bytes)")
    return 0


def main(
    argv: Sequence[str] | None = None,
    *,
    environ: Mapping[str, str] | None = None,
    store: R2Store | None = None,
    now: datetime | None = None,
) -> int:
    environ = os.environ if environ is None else environ
    args = _parse_args(argv)
    try:
        return run_backup(args, environ, store, now or datetime.now(UTC))
    except ConfigError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
