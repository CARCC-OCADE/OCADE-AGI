#!/usr/bin/env python3
"""Deploy the built Docusaurus site to ocade.in/docs/* through the Cloudflare API.

Creates (or reuses) the KV namespace and the ``ocade-docs`` Worker and adds the
``ocade.in/docs/*`` route. It never touches the landing Worker or the "/" route,
so rollback is deleting that one route. Auth comes from the environment's
Cloudflare credential; this script never prints a token.

Usage: python scripts/deploy_docs_site.py website/build
"""
from __future__ import annotations

import base64
import json
import os
import sys
import urllib.request
import uuid
from pathlib import Path

API = "https://api.cloudflare.com/client/v4"
ZONE_NAME = "ocade.in"
WORKER = "ocade-docs"
NAMESPACE = "ocade-docs-static"
ROUTE = "ocade.in/docs/*"
ROOT = Path(__file__).resolve().parent.parent


def call(method: str, path: str, body: bytes | None = None, ctype: str = "application/json") -> dict:
    headers = {"content-type": ctype}
    if token := os.environ.get("CLOUDFLARE_API_TOKEN"):
        headers["authorization"] = f"Bearer {token}"
    req = urllib.request.Request(f"{API}{path}", data=body, method=method, headers=headers)
    with urllib.request.urlopen(req, timeout=120) as resp:
        out = json.load(resp)
    if not out.get("success"):
        raise SystemExit(f"cloudflare {method} {path} failed: {out.get('errors')}")
    return out


def account_id() -> str:
    if account := os.environ.get("CLOUDFLARE_ACCOUNT_ID"):
        return account
    accounts = call("GET", "/accounts")["result"]
    if len(accounts) != 1:
        raise SystemExit("Set CLOUDFLARE_ACCOUNT_ID to select the deployment account")
    return accounts[0]["id"]


def namespace_id(acct: str) -> str:
    for ns in call("GET", f"/accounts/{acct}/storage/kv/namespaces?per_page=100")["result"]:
        if ns["title"] == NAMESPACE:
            return ns["id"]
    created = call("POST", f"/accounts/{acct}/storage/kv/namespaces", json.dumps({"title": NAMESPACE}).encode())
    return created["result"]["id"]


def upload_site(acct: str, ns: str, build: Path) -> int:
    items = []
    for path in sorted(p for p in build.rglob("*") if p.is_file()):
        key = "docs/" + path.relative_to(build).as_posix()
        items.append({"key": key, "value": base64.b64encode(path.read_bytes()).decode(), "base64": True})
    for i in range(0, len(items), 100):
        call("PUT", f"/accounts/{acct}/storage/kv/namespaces/{ns}/bulk", json.dumps(items[i:i + 100]).encode())
    return len(items)


def upload_worker(acct: str, ns: str) -> None:
    source = (ROOT / "docs-site-worker" / "worker.mjs").read_bytes()
    upload_module(acct, WORKER, source, [
        {"type": "kv_namespace", "name": "DOCS", "namespace_id": ns},
    ])


def upload_module(acct: str, worker: str, source: bytes, bindings: list[dict]) -> None:
    meta = {
        "main_module": "worker.mjs",
        "compatibility_date": "2026-01-01",
        "bindings": bindings,
    }
    boundary = uuid.uuid4().hex
    parts = [
        ('form-data; name="metadata"', "application/json", json.dumps(meta).encode()),
        ('form-data; name="worker.mjs"; filename="worker.mjs"', "application/javascript+module", source),
    ]
    body = b"".join(
        f"--{boundary}\r\nContent-Disposition: {disp}\r\nContent-Type: {ctype}\r\n\r\n".encode() + data + b"\r\n"
        for disp, ctype, data in parts
    ) + f"--{boundary}--\r\n".encode()
    call("PUT", f"/accounts/{acct}/workers/scripts/{worker}", body, f"multipart/form-data; boundary={boundary}")


def ensure_route() -> None:
    zone = call("GET", f"/zones?name={ZONE_NAME}")["result"][0]["id"]
    routes = call("GET", f"/zones/{zone}/workers/routes")["result"]
    if any(r["pattern"] == ROUTE for r in routes):
        return
    call("POST", f"/zones/{zone}/workers/routes", json.dumps({"pattern": ROUTE, "script": WORKER}).encode())


def main() -> None:
    build = Path(sys.argv[1]).resolve()
    if not (build / "index.html").is_file():
        raise SystemExit(f"{build} has no index.html; build the website first")
    acct = account_id()
    ns = namespace_id(acct)
    count = upload_site(acct, ns, build)
    upload_worker(acct, ns)
    ensure_route()
    print(f"uploaded {count} files; route {ROUTE} -> {WORKER}")


if __name__ == "__main__":
    main()
