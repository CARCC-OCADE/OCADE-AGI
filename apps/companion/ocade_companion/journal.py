"""Where each running task has got to, saved after every step. After sleep, a restart or lost internet the task goes
on from there: finished steps are known and are not done again, and a step cut off half way is checked first."""

from __future__ import annotations

import json
from pathlib import Path

from . import client


def _folder() -> Path:
    path = client.config_dir() / "running"
    path.mkdir(exist_ok=True)
    return path


class Journal:
    """One agent's progress on one task. Swarm workers each keep their own, named by role."""

    def __init__(self, task_id: str, role: str = ""):
        self.path = _folder() / (client.safe_name(f"{task_id}-{role}" if role else task_id) + ".json")

    def load(self) -> dict | None:
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            return data if isinstance(data.get("contents"), list) else None
        except (OSError, ValueError, AttributeError):
            return None

    def save(self, contents: list, steps: list, doing: dict | None = None, replies: list | None = None) -> None:
        # Pictures are left out: a resumed task looks at the screen again anyway.
        turns = [{**turn, "parts": [p for p in turn["parts"] if "inlineData" not in p]} for turn in contents]
        temporary = self.path.with_suffix(".tmp")
        temporary.write_text(json.dumps({"contents": turns, "steps": steps, "doing": doing, "replies": replies or []}), encoding="utf-8")
        temporary.replace(self.path)

    def done(self) -> None:
        self.path.unlink(missing_ok=True)


def begun(task_id: str) -> bool:
    """Marks a command as started. True when it had started before a restart."""
    mark = _folder() / (client.safe_name(task_id) + ".begun")
    before = mark.exists()
    mark.touch()
    return before


def clear(task_id: str) -> None:
    """Nothing of this task goes on: it ended or was stopped."""
    name = client.safe_name(task_id)
    for path in _folder().glob(name + "*"):
        if path.stem == name or path.stem.startswith(name + "-"):
            path.unlink(missing_ok=True)


def note(task_id: str, data: dict) -> None:
    """A team's parts and what became of each, so a restart goes on with the same split."""
    path = _folder() / (client.safe_name(task_id) + "-plan.json")
    path.with_suffix(".tmp").write_text(json.dumps(data), encoding="utf-8")
    path.with_suffix(".tmp").replace(path)


def noted(task_id: str) -> dict:
    try:
        return json.loads((_folder() / (client.safe_name(task_id) + "-plan.json")).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def cut_skill(data: dict) -> str:
    """For the planner: a saved skill was running when OCADE restarted. Its finished steps are not run again."""
    doing = data.get("doing")
    return (f"\nOCADE restarted while it ran a saved skill for this goal. {len(data['steps'])} of its steps are done: do not repeat them. "
            + (f"The step {doing['name']} {json.dumps(doing.get('args', {}))[:600]} was cut off and may or may not have happened. " if doing else "")
            + "Check the current state and finish the goal from here.")


def interrupted(data: dict) -> dict:
    """The turn that tells the planner what was cut off, so it checks before repeating. Every call of a half-finished
    reply gets an answer: the results so far, "cut off" for the one that was running and "not run" for the rest."""
    doing, last, parts = data.get("doing"), data["contents"][-1], []
    text = "OCADE restarted in the middle of this task. Finished steps stay done: do not repeat them. "
    if doing:
        text += (f"The step {doing['name']} {json.dumps(doing.get('args', {}))[:600]} was cut off and may or may not have happened. "
                 "Check the real state first, and repeat it only if it did not happen.")
    else:
        text += "Look at the current state and go on with the next step."
    if last.get("role") == "model":
        replies = data.get("replies") or []
        calls = [p["functionCall"] for p in last["parts"] if "functionCall" in p]
        for i, fc in enumerate(calls):
            cut = "cut off by a restart: check whether it happened" if i == len(replies) and doing else "not run yet: OCADE restarted"
            parts.append(replies[i] if i < len(replies) else {"functionResponse": {"name": fc.get("name", ""), "response": {"ok": False, "output": cut}}})
    return {"role": "user", "parts": [*parts, {"text": text}]}


def keep_outcome(body: dict) -> None:
    """A finished task whose result could not be sent yet."""
    folder = client.config_dir() / "outcomes"
    folder.mkdir(exist_ok=True)
    (folder / (client.safe_name(body["task_id"]) + ".json")).write_text(json.dumps(body), encoding="utf-8")


def send_outcomes(token: str) -> int:
    """Sends kept results. Returns how many went out."""
    sent = 0
    for path in sorted((client.config_dir() / "outcomes").glob("*.json")):
        try:
            client.call("report", json.loads(path.read_text(encoding="utf-8")), token)
        except client.ApiError as error:
            if error.code == "network" or error.status >= 500:
                return sent
        except ValueError:
            pass  # a half-written file has nothing to send
        path.unlink(missing_ok=True)
        sent += 1
    return sent
