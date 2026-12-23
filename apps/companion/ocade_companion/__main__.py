"""ocade-companion [--workspace DIR] [--iphone [WDA_URL] | --android [SERIAL]] [tray | connect [LINK] | once | serve | skill NAME | stop | ci [--swarm] GOAL_FILE]

connect with no LINK opens ocade.in to connect this computer; with an ocade://connect link (what the
browser passes) it connects at once. Then the tray starts, unless it is already running.
skill runs a saved skill with no internet and no model. stop halts everything the tray is doing.

--android drives an Android phone over adb (USB debugging; SERIAL picks one of several).
--iphone drives an iPhone attached to this computer through WebDriverAgent (default http://127.0.0.1:8100);
it is connected as its own phone device and `serve` keeps it answering tasks."""

from __future__ import annotations

import json
import os
import platform
import sys
import threading
import time
import urllib.request

from . import screen, tools
from .agent import run_task
from .client import ApiError, Device, call
from .wake import Wake


COMMANDS = {"tray", "connect", "once", "serve", "skill", "stop", "ci"}


def github_oidc() -> str:
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=ocade-app"
    request = urllib.request.Request(url, headers={"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.loads(response.read())["value"]


def once(token: str, runner=None) -> int:
    task = call("poll", {}, token).get("task")
    if not task:
        print("no queued task")
        return 0
    status, result = run_task(token, task, run=runner)
    print(json.dumps({"task_id": task["id"], "status": status, "result": result}))
    return 0 if status == "done" else 1


def serve(token: str, runner) -> int:
    """Answers tasks until stopped (Ctrl+C): at once through the instant channel, by polling when it is down."""
    look = threading.Event()
    wake = Wake(look.set)
    while True:
        try:
            reply = call("poll", {}, token)
            wake.use(reply.get("wake"))
            if reply.get("task"):
                status, result = run_task(token, reply["task"], run=runner, rules=reply.get("rules"))
                print(json.dumps({"task_id": reply["task"]["id"], "status": status, "result": result}), flush=True)
                continue
        except ApiError as error:
            if error.code == "device_revoked":
                print("this device was removed on ocade.in", file=sys.stderr)
                return 1
        look.wait(20 if wake.up.is_set() else 1.5)
        look.clear()


def tray(updated: bool = False) -> int:
    from . import updater
    from .tray import Tray, single_instance

    lock = single_instance()
    if lock is None:
        return 0  # already waiting in the tray
    if updated:
        updater.confirm()
    app = Tray()
    app.lock = lock
    app.run()
    lock.close()
    return 0


def skill(name: str) -> int:
    from . import skills

    found = next((s for s in skills.all_skills() if name in (s["id"], s["name"])), None)
    if found is None:
        print("no saved skill with that name: " + ", ".join(s["name"] for s in skills.all_skills()), file=sys.stderr)
        return 2
    status, result = run_task("", {"id": f"local-{int(time.time())}", "goal": json.dumps({"id": found["id"]}), "scope": ["do:skill"]})
    print(result)
    return 0 if status == "done" else 1


def connect(device: Device, link: str) -> int:
    import webbrowser

    from .system import claim_from

    try:
        if link:
            claim = claim_from(link)
            if not claim:
                print("not an OCADE connect link", file=sys.stderr)
                return 2
            device.redeem(claim)
        elif not device.connect(webbrowser.open):
            print("not connected: the link expired before it was approved", file=sys.stderr)
            return 1
    except ApiError as error:
        print(f"connecting failed: {error.code}", file=sys.stderr)
        return 1
    print("connected")
    return tray() if device.kind is None else 0  # a phone's connection is then used with `serve`


def main() -> int:
    screen.real_pixels()
    args = sys.argv[1:]
    if args[:1] == ["--window"]:
        from .panel import run as window

        window()
        return 0
    if args[:1] == ["--bubble"]:
        from .bubble import main as bubble

        bubble()
        return 0
    if args[:1] == ["--dialog"] and len(args) == 5:
        from .tray import dialog

        dialog(*args[1:])
        return 0
    if args[:1] == ["--workspace"] and len(args) >= 2:
        tools.use_workspace(args[1])
        args = args[2:]
    runner, device = None, Device()
    if args[:1] == ["--iphone"]:
        url = args[1] if len(args) > 1 and args[1].startswith("http") else "http://127.0.0.1:8100"
        args = args[2:] if len(args) > 1 and args[1].startswith("http") else args[1:]
        from .client import config_dir
        from .iphone import WDA, tools_for

        device = Device(config_dir() / "iphone.json")
        if args[:1] != ["connect"]:
            wda = WDA(url)
            wda.start()
            runner = tools_for(wda)
        args = args or ["serve"]
    elif args[:1] == ["--android"]:
        serial = args[1] if len(args) > 1 and args[1] not in COMMANDS else ""
        args = args[2:] if serial else args[1:]
        from .android import ADB
        from .android import tools_for as android_tools
        from .client import config_dir

        device = Device(config_dir() / "android.json")
        if args[:1] != ["connect"]:
            adb = ADB(serial)
            adb.start()
            runner = android_tools(adb)
        args = args or ["serve"]
    args = args or ["tray"]
    if args[0] == "tray":
        return tray()
    if args[:1] == ["--updated"]:
        return tray(updated=True)
    if args[0] == "connect":
        return connect(device, args[1] if len(args) > 1 else "")
    if args[0] == "skill" and len(args) == 2:
        return skill(args[1])
    if args[0] == "stop":
        from .panel import send

        send("stop")
        return 0
    if args[0] == "once":
        return once(device.token, runner)
    if args[0] == "serve":
        return serve(device.token, runner)
    if args[0] == "ci" and len(args) in (2, 3) and args[-2:-1] in (["ci"], ["--swarm"]):
        with open(args[-1], encoding="utf-8") as handle:
            goal = handle.read().strip()
        kind = device.kind or platform.system()
        reply = call("ci", {"goal": goal, "name": "GitHub runner", "platform": kind, "team": "--swarm" in args},
                     github_oidc())
        return once(reply["token"], runner)
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
