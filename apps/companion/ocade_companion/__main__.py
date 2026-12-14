"""ocade-companion [tray | pair CODE | once | ci GOAL_FILE]"""

from __future__ import annotations

import json
import os
import platform
import sys
import urllib.request

from .agent import run_task
from .client import Device, call


def github_oidc() -> str:
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=ocade-app"
    request = urllib.request.Request(url, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read())["value"]


def once(token: str) -> int:
    task = call("poll", {}, token).get("task")
    if not task:
        print("no queued task")
        return 0
    status, result = run_task(token, task)
    print(json.dumps({"task_id": task["id"], "status": status, "result": result}))
    return 0 if status == "done" else 1


def main() -> int:
    args = sys.argv[1:] or ["tray"]
    if args[0] == "tray":
        from .tray import Tray

        Tray().run()
        return 0
    if args[0] == "pair" and len(args) == 2:
        Device().pair(args[1])
        print("paired")
        return 0
    if args[0] == "once":
        return once(Device().token)
    if args[0] == "ci" and len(args) == 2:
        with open(args[1], encoding="utf-8") as handle:
            goal = handle.read().strip()
        reply = call("ci", {"goal": goal, "name": "GitHub runner", "platform": platform.system()}, github_oidc())
        return once(reply["token"])
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
