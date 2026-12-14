"""Update the public Worker and its wildcard routes. Preserve dedicated account routes."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
from pathlib import Path

from deploy_docs_site import ZONE_NAME, account_id, call, upload_module

WORKER = "ocade-site"


def upload_docs(account: str, namespace: str, folder: Path) -> None:
    endpoint = f"/accounts/{account}/storage/kv/namespaces/{namespace}/bulk"
    index = (folder / "site-index.json").read_bytes()
    names = {entry[0] for entry in json.loads(index).values()}
    for name in sorted(names):
        if len(name) != 64 or any(c not in "0123456789abcdef" for c in name):
            raise ValueError("Invalid pack key")
        data = (folder / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != name:
            raise ValueError("Corrupt documentation pack")
        body = [{"key": name, "base64": True, "value": base64.b64encode(data).decode()}]
        call("PUT", endpoint, json.dumps(body).encode())
    call("PUT", endpoint, json.dumps([{"key": "site:index", "value": index.decode()}]).encode())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--packs", type=Path)
    parser.add_argument("--publishable-key", required=True, help="Supabase publishable (public) key for /app")
    parser.add_argument("--namespace", action="append", default=[], metavar="TITLE=ID",
                        help="KV namespace id, for tokens that cannot list namespaces")
    args = parser.parse_args()
    account = account_id()
    ids = dict(item.split("=", 1) for item in args.namespace)
    if not ids:
        namespaces = call("GET", f"/accounts/{account}/storage/kv/namespaces?per_page=100")["result"]
        ids = {n["title"]: n["id"] for n in namespaces}
    zone = call("GET", f"/zones?name={ZONE_NAME}")["result"][0]["id"]
    endpoint = f"/zones/{zone}/workers/routes"
    existing = {r["pattern"]: r for r in call("GET", endpoint)["result"]}
    patterns = [ZONE_NAME + "/*", "www." + ZONE_NAME + "/*"]
    for pattern in patterns:
        if pattern in existing and existing[pattern].get("script") != WORKER:
            raise SystemExit(f"Another worker owns {pattern}")
    if args.packs:
        upload_docs(account, ids["ocade-docs-static"], args.packs)
    upload_module(account, WORKER, args.bundle.read_bytes(), [
        {"type": "service", "name": "APP", "service": "ocade-web"},
        {"type": "kv_namespace", "name": "BUNDLE", "namespace_id": ids["ocade-desktop-web-static"]},
        {"type": "kv_namespace", "name": "DOCS", "namespace_id": ids["ocade-docs-static"]},
        {"type": "r2_bucket", "name": "MODELS", "bucket_name": "ocade-private-models"},
        {"type": "plain_text", "name": "SUPABASE_PUBLISHABLE_KEY", "text": args.publishable_key},
    ])
    for pattern in patterns:
        if pattern not in existing:
            call("POST", endpoint, json.dumps({"pattern": pattern, "script": WORKER}).encode())


if __name__ == "__main__":
    main()
