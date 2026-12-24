"""Proof receipts: every task leaves a record of what was done, by which agent, how long each step took and
a SHA-256 fingerprint of each file it made, so the result can be checked later rather than taken on trust."""

from __future__ import annotations

import hashlib
import json
import threading
import time

from . import secrets, tools

FILE_ARGS = ("path", "output")
_steps: dict[str, list[dict]] = {}
_lock = threading.Lock()


def record(task_id: str, role: str, name: str, args: dict, ok: bool, output: str, seconds: float) -> None:
    entry = {"agent": role or "OCADE", "action": name, "ok": ok, "seconds": round(seconds, 3), "output": secrets.mask(output)[:300]}
    entry.update({k: str(args[k]) for k in FILE_ARGS if args.get(k)})
    with _lock:
        _steps.setdefault(task_id, []).append(entry)


def _fingerprints(steps: list[dict]) -> dict[str, str]:
    prints = {}
    for step in steps:
        for k in FILE_ARGS:
            if not (step["ok"] and step.get(k)) or step["action"] in ("read_file", "open_path"):
                continue
            for name in (step[k], step[k] + ".xlsx", step[k] + ".png"):
                try:
                    target = tools.inside(name)
                except ValueError:
                    break
                if target.is_file():
                    prints[name] = hashlib.sha256(target.read_bytes()).hexdigest()
                    break
    return prints


def write(task: dict, status: str, result: str) -> str:
    """Saves receipts/<task id>.json in the workspace and returns its relative path."""
    with _lock:
        steps = _steps.pop(task["id"], [])
    body = {"task": task["id"], "goal": secrets.mask(task.get("goal", "")), "status": status, "result": secrets.mask(result),
            "finished": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "steps": steps,
            "seconds": round(sum(s["seconds"] for s in steps), 3), "files": _fingerprints(steps)}
    body["fingerprint"] = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()
    name = f"receipts/{task['id']}.json"
    tools.inside(name).write_text(json.dumps(body, indent=2), encoding="utf-8")
    return name
