"""Deploy the portal to dedicated routes on ocade.in. Switch the root explicitly and last."""

from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path

from deploy_docs_site import ZONE_NAME, account_id, call, upload_module

WORKER = "ocade-portal"
PATHS = ("/investor-assets/*", "/portal.css", "/portal.js", "/privacy", "/terms", "/contact", "/login",
         "/auth/callback", "/chat", "/admin")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("--switch-root", action="store_true")
    args = parser.parse_args()
    public_key = os.environ["SUPABASE_PUBLISHABLE_KEY"]
    if not re.fullmatch(r"sb_publishable_[\w-]+", public_key):
        raise SystemExit("Expected a Supabase publishable key")
    zone = call("GET", f"/zones?name={ZONE_NAME}")["result"][0]["id"]
    endpoint = f"/zones/{zone}/workers/routes"
    existing = {r["pattern"]: r for r in call("GET", endpoint)["result"]}
    paths = [*PATHS, "/"] if args.switch_root else PATHS
    for path in paths:
        route = existing.get(ZONE_NAME + path)
        if route and route.get("script") not in (WORKER, "ocade-landing"):
            raise SystemExit(f"Another worker owns {path}")
    upload_module(account_id(), WORKER, args.bundle.read_bytes(), [
        {"type": "plain_text", "name": "SUPABASE_PUBLISHABLE_KEY", "text": public_key}
    ])
    for path in paths:
        pattern = ZONE_NAME + path
        route = existing.get(pattern)
        payload = json.dumps({"pattern": pattern, "script": WORKER}).encode()
        if not route:
            call("POST", endpoint, payload)
        elif route["script"] != WORKER:
            call("PUT", f"{endpoint}/{route['id']}", payload)
        print(f"{pattern} -> {WORKER}")


if __name__ == "__main__":
    main()
