"""Additively upload the companion installer to R2 under releases/companion/<version>/.

Dry-run is the default: it reads the files, hashes them, checks every target key with a read-only
HEAD and prints the plan without writing. ``--upload`` performs the PUTs.

Invariants:
  * Every key is built as releases/companion/<version>/<filename>, so nothing outside that prefix
    is reachable from this tool, whatever the arguments.
  * A key that already exists is refused unless ``--allow-overwrite`` is given. The check runs for
    every key, manifest included, before the first PUT, so a refusal uploads nothing.
  * Nothing is deleted. The transport has no DELETE path here.
  * The manifest (filename, key, size, sha256 per file) is uploaded last, after the files it lists.

Credentials and the bucket come from the CLOUDFLARE_R2_* variables that scripts/releases/r2.py
already reads; no new configuration is introduced.

    python -m scripts.releases.companion_publish --version 0.1.0 --file apps/companion/dist/ocade-companion
    python -m scripts.releases.companion_publish --version 0.1.0 --file <path> --upload
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from scripts.releases import r2

COMPANION_ROOT = "releases/companion/"
MANIFEST_NAME = "manifest.json"
MANIFEST_CONTENT_TYPE = "application/json"
_VERSION_RE = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+")

Fetcher = Callable[..., r2.Response]


@dataclass(frozen=True)
class Upload:
    """One object the publish would write: its logical key, its bytes' identity and its payload."""

    name: str
    key: str
    size: int
    sha256: str
    content_type: str | None
    payload: Path | bytes


def version_prefix(version: str) -> str:
    """The only directory this tool writes into: releases/companion/<X.Y.Z>/."""
    if not isinstance(version, str) or not _VERSION_RE.fullmatch(version):
        raise ValueError(f"companion version must be X.Y.Z, got {version!r}")
    return f"{COMPANION_ROOT}{version}/"


def target_key(version: str, filename: str) -> str:
    """Key of one file under the version prefix. Rejects anything that is not a bare filename."""
    prefix = version_prefix(version)
    if "/" in filename:
        raise ValueError(f"companion file must be a bare filename, got {filename!r}")
    key = prefix + r2.relative_artifact_path(filename)
    if not key.startswith(prefix):
        raise ValueError(f"target key escapes {prefix}: {key!r}")
    return key


def build_plan(version: str, files: list[Path]) -> list[Upload]:
    """Hash every file and return the uploads in publish order, manifest last."""
    if not files:
        raise ValueError("no files to publish")
    names = [path.name for path in files]
    if len(set(names)) != len(names):
        raise ValueError("two files share a filename; each must have its own name")
    if MANIFEST_NAME in names:
        raise ValueError(f"{MANIFEST_NAME} is written by this tool; rename the input file")
    uploads: list[Upload] = []
    for path in files:
        if not path.is_file():
            raise ValueError(f"not a file: {path}")
        uploads.append(Upload(
            name=path.name,
            key=target_key(version, path.name),
            size=path.stat().st_size,
            sha256=r2.file_sha256(str(path)),
            content_type=r2.content_type_for(path.name),
            payload=path,
        ))
    manifest = manifest_bytes(version, uploads)
    uploads.append(Upload(
        name=MANIFEST_NAME,
        key=target_key(version, MANIFEST_NAME),
        size=len(manifest),
        sha256=hashlib.sha256(manifest).hexdigest(),
        content_type=MANIFEST_CONTENT_TYPE,
        payload=manifest,
    ))
    return uploads


def manifest_bytes(version: str, uploads: list[Upload]) -> bytes:
    """The JSON manifest that names every file this publish carries, with its size and sha256."""
    body = {
        "version": version,
        "files": [
            {"name": upload.name, "key": upload.key, "size": upload.size, "sha256": upload.sha256}
            for upload in uploads
        ],
    }
    return (json.dumps(body, indent=2, sort_keys=True) + "\n").encode("utf-8")


def existing_keys(uploads: list[Upload], *, creds: dict[str, str], base: str, bucket: str,
                  fetcher: Fetcher | None = None) -> list[str]:
    """Target keys that already exist in the bucket. Read-only: HEAD only."""
    existing = []
    for upload in uploads:
        if r2.head_object(creds, base, bucket, upload.key, r2.amz_timestamp(), fetcher=fetcher) is not None:
            existing.append(upload.key)
    return existing


def publish(uploads: list[Upload], *, creds: dict[str, str], base: str, bucket: str,
            allow_overwrite: bool, fetcher: Fetcher | None = None) -> None:
    """PUT every upload in order. Without allow_overwrite each PUT is conditional on the key being absent."""
    conditions = {} if allow_overwrite else {"If-None-Match": "*"}
    for upload in uploads:
        r2.put_object(creds, base, bucket, upload.key, upload.payload, r2.amz_timestamp(),
                      upload.content_type, conditions, fetcher)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="companion_publish",
        description="Additively upload the companion installer to releases/companion/<version>/ in R2.",
    )
    parser.add_argument("--version", required=True, help="companion version, X.Y.Z")
    parser.add_argument("--file", dest="files", action="append", required=True, type=Path,
                        metavar="PATH", help="file to publish (repeatable); stored under its basename")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", dest="dry_run", action="store_true",
                      help="print the plan and the target keys; write nothing (default)")
    mode.add_argument("--upload", dest="dry_run", action="store_false",
                      help="write the files and the manifest to R2")
    parser.add_argument("--allow-overwrite", action="store_true",
                        help="replace objects whose keys already exist (default: refuse)")
    parser.set_defaults(dry_run=True)
    return parser


def _print_plan(uploads: list[Upload], existing: set[str], *, base: str, bucket: str,
                allow_overwrite: bool) -> None:
    print(f"bucket {bucket} at {base}")
    print(f"{len(uploads)} object(s), manifest last:")
    for upload in uploads:
        if upload.key not in existing:
            state = "new"
        elif allow_overwrite:
            state = "EXISTS, will overwrite"
        else:
            state = "EXISTS, refused"
        print(f"  {upload.key}  {upload.size} bytes  sha256={upload.sha256}  [{state}]")
    manifest = next(upload for upload in uploads if upload.name == MANIFEST_NAME)
    if isinstance(manifest.payload, bytes):
        print(manifest.payload.decode("utf-8"), end="")


def main(argv: list[str] | None = None, *, fetcher: Fetcher | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        uploads = build_plan(args.version, args.files)
    except ValueError as err:
        print(f"::error::{err}", file=sys.stderr)
        return 2
    creds, base, bucket = r2.credentials()
    existing = set(existing_keys(uploads, creds=creds, base=base, bucket=bucket, fetcher=fetcher))
    _print_plan(uploads, existing, base=base, bucket=bucket, allow_overwrite=args.allow_overwrite)
    if existing and not args.allow_overwrite:
        print(f"::error::{len(existing)} target key(s) already exist; nothing uploaded "
              "(pass --allow-overwrite to replace them)", file=sys.stderr)
        return 1
    if args.dry_run:
        print("dry-run: nothing written (pass --upload to publish)")
        return 0
    publish(uploads, creds=creds, base=base, bucket=bucket,
            allow_overwrite=args.allow_overwrite, fetcher=fetcher)
    print(f"uploaded {len(uploads)} object(s) under {version_prefix(args.version)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
