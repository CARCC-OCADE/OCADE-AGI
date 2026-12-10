#!/usr/bin/env python3
"""Back up the Supabase schema (DDL only) to the PRIVATE model bucket.

This script never connects to Supabase. The owner dumps the schema locally and
hands the file to the script:

    pg_dump --schema-only --no-owner --no-privileges \
        --dbname "$SUPABASE_DB_URL" --file supabase-schema.sql

    # $SUPABASE_DB_URL is the direct (non-pooled) connection string from the
    # Supabase dashboard. Use a read-only role. The dump must not contain data
    # rows; the script refuses input that does.

Then:

    python -m scripts.supabase.backup_schema supabase-schema.sql           # dry run (default)
    python -m scripts.supabase.backup_schema supabase-schema.sql --upload  # real write

Guarantees:
- Dry run is the default. It prints the object keys it would write, touches no
  network and exits 0.
- A real run (--upload) writes only to the private bucket ocade-private-models,
  only under supabase-schema/<UTC YYYYMMDDTHHMMSSZ>/. Release buckets and any
  other bucket are refused.
- Nothing is overwritten. Every key is checked for existence before the first
  write, and each PUT carries If-None-Match: * so a race is refused by R2 too.
- Only schema DDL and a manifest (sha256 and size of each file) are written.
  Input containing COPY/INSERT data rows or credential-shaped strings is refused.

Exit codes: 0 success or dry run, 2 refused (nothing written).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Callable, Protocol

PRIVATE_BUCKET = "ocade-private-models"
RELEASE_BUCKETS = frozenset({"ocade-releases"})
KEY_ROOT = "supabase-schema"
SCHEMA_NAME = "schema.sql"
MANIFEST_NAME = "manifest.json"
MANIFEST_FORMAT = "ocade-supabase-schema-backup"
MANIFEST_VERSION = 1

_STAMP_RE = re.compile(r"\d{8}T\d{6}Z")
_KEY_RE = re.compile(rf"{KEY_ROOT}/(\d{{8}}T\d{{6}}Z)/({SCHEMA_NAME}|{MANIFEST_NAME})")

# Data rows: pg_dump --schema-only emits neither, so their presence means the
# wrong dump was supplied.
_DATA_RE = (
    re.compile(r"^COPY\s+\S.*\s+FROM\s+stdin", re.IGNORECASE | re.MULTILINE),
    re.compile(r"^INSERT\s+INTO\s", re.IGNORECASE | re.MULTILINE),
)
# Credential shapes that must never reach a bucket: a Supabase JWT (the
# service_role key is one), a secret API key, or a database URL with a password.
_SECRET_RE = (
    re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    re.compile(r"sb_secret_[A-Za-z0-9_-]{8,}"),
    re.compile(r"postgres(?:ql)?://[^\s:/@]+:[^\s@]+@"),
)


class BackupRefused(Exception):
    """A refusal. Nothing has been written when this is raised."""


class Uploader(Protocol):
    def exists(self, bucket: str, key: str) -> bool: ...

    def put_if_absent(self, bucket: str, key: str, body: bytes, content_type: str) -> None: ...


@dataclass(frozen=True)
class PlannedObject:
    name: str
    key: str
    body: bytes
    content_type: str


def utc_stamp(now: datetime) -> str:
    if now.tzinfo is None:
        raise ValueError("backup timestamp must be timezone-aware")
    return now.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def validate_bucket(bucket: str) -> None:
    if bucket in RELEASE_BUCKETS:
        raise BackupRefused(f"refusing release bucket {bucket!r}; schema backups go to {PRIVATE_BUCKET!r}")
    if bucket != PRIVATE_BUCKET:
        raise BackupRefused(f"refusing bucket {bucket!r}; the only allowed bucket is {PRIVATE_BUCKET!r}")


def _check_key_in_prefix(key: str) -> None:
    if _KEY_RE.fullmatch(key) is None:
        raise BackupRefused(f"key outside the schema backup prefix: {key!r}")


def object_key(stamp: str, name: str) -> str:
    if not _STAMP_RE.fullmatch(stamp):
        raise BackupRefused(f"malformed backup stamp {stamp!r}")
    if name not in (SCHEMA_NAME, MANIFEST_NAME):
        raise BackupRefused(f"unexpected object name {name!r}")
    key = f"{KEY_ROOT}/{stamp}/{name}"
    _check_key_in_prefix(key)
    return key


def scan_schema(text: str) -> None:
    for pattern in _DATA_RE:
        if pattern.search(text):
            raise BackupRefused("input contains data rows (COPY/INSERT); supply a --schema-only dump")
    for pattern in _SECRET_RE:
        if pattern.search(text):
            raise BackupRefused("input contains a credential-shaped string; refusing to upload it")


def build_manifest(stamp: str, bucket: str, schema_name: str, schema: bytes, created_at: datetime) -> bytes:
    manifest = {
        "format": MANIFEST_FORMAT,
        "version": MANIFEST_VERSION,
        "created_at": created_at.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "bucket": bucket,
        "prefix": f"{KEY_ROOT}/{stamp}/",
        "source": "pg_dump --schema-only",
        "files": [
            {
                "name": schema_name,
                "key": object_key(stamp, SCHEMA_NAME),
                "sha256": hashlib.sha256(schema).hexdigest(),
                "size": len(schema),
            }
        ],
    }
    return (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8")


def plan_backup(schema: bytes, *, stamp: str, bucket: str, created_at: datetime) -> list[PlannedObject]:
    validate_bucket(bucket)
    try:
        text = schema.decode("utf-8")
    except UnicodeDecodeError as err:
        raise BackupRefused("input is not UTF-8 text; supply a plain pg_dump --schema-only file") from err
    scan_schema(text)
    manifest = build_manifest(stamp, bucket, SCHEMA_NAME, schema, created_at)
    return [
        PlannedObject(SCHEMA_NAME, object_key(stamp, SCHEMA_NAME), schema, "application/sql"),
        PlannedObject(MANIFEST_NAME, object_key(stamp, MANIFEST_NAME), manifest, "application/json"),
    ]


def run(
    schema_path: Path,
    *,
    upload: bool,
    bucket: str = PRIVATE_BUCKET,
    now: datetime,
    uploader: Uploader | None = None,
    out: Callable[[str], None] = print,
) -> int:
    schema = schema_path.read_bytes()
    stamp = utc_stamp(now)
    planned = plan_backup(schema, stamp=stamp, bucket=bucket, created_at=now)
    if not upload:
        out("dry run: nothing written. Objects that --upload would write:")
        for obj in planned:
            out(f"  {bucket}/{obj.key}  ({len(obj.body)} bytes)")
        out("re-run with --upload to write them")
        return 0
    if uploader is None:
        uploader = R2PrivateUploader()
    for obj in planned:
        if uploader.exists(bucket, obj.key):
            raise BackupRefused(f"refusing to overwrite existing object {obj.key!r}")
    for obj in planned:
        uploader.put_if_absent(bucket, obj.key, obj.body, obj.content_type)
        out(f"wrote {bucket}/{obj.key}")
    return 0


def main(
    argv: list[str] | None = None,
    *,
    now: datetime | None = None,
    uploader: Uploader | None = None,
) -> int:
    parser = argparse.ArgumentParser(description="Back up a pg_dump --schema-only file to the private bucket.")
    parser.add_argument("schema_file", type=Path, help="output of pg_dump --schema-only")
    parser.add_argument("--upload", action="store_true", help="write to R2 (default: dry run)")
    parser.add_argument("--bucket", default=PRIVATE_BUCKET, help=f"must be {PRIVATE_BUCKET}")
    args = parser.parse_args(argv)
    try:
        return run(
            args.schema_file,
            upload=args.upload,
            bucket=args.bucket,
            now=now or datetime.now(UTC),
            uploader=uploader,
        )
    except BackupRefused as err:
        print(f"refused: {err}", file=sys.stderr)
        return 2


class R2PrivateUploader:
    """Signed S3-API calls to R2, scoped to the private bucket by the caller."""

    def __init__(self) -> None:
        from scripts.releases import r2

        self._creds = {
            "access_key_id": r2.required_env("CLOUDFLARE_R2_ACCESS_KEY_ID"),
            "secret_key": r2.required_env("CLOUDFLARE_R2_SECRET_ACCESS_KEY"),
        }
        self._base = r2.s3_endpoint(r2.required_env("CLOUDFLARE_R2_ACCOUNT_ID"))
        self._r2 = r2

    def _url(self, bucket: str, key: str) -> str:
        return f"{self._base}/{bucket}/{self._r2.encode_key_path(key)}"

    def exists(self, bucket: str, key: str) -> bool:
        validate_bucket(bucket)
        try:
            self._r2.signed_request("HEAD", self._url(bucket, key), creds=self._creds, now=self._r2.amz_timestamp())
        except self._r2.R2RequestError as err:
            if err.status == 404:
                return False
            raise
        return True

    def put_if_absent(self, bucket: str, key: str, body: bytes, content_type: str) -> None:
        validate_bucket(bucket)
        try:
            self._r2.signed_request(
                "PUT",
                self._url(bucket, key),
                body=body,
                body_hash=hashlib.sha256(body).hexdigest(),
                content_length=len(body),
                creds=self._creds,
                now=self._r2.amz_timestamp(),
                content_type=content_type,
                extra_headers={"If-None-Match": "*"},
            )
        except self._r2.R2RequestError as err:
            if err.status == 412:
                raise BackupRefused(f"object appeared during upload, refusing to overwrite: {key!r}") from err
            raise


if __name__ == "__main__":
    raise SystemExit(main())
