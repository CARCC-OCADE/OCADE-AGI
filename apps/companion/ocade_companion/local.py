"""Actions that need no model: undo, saved skills, teaching, automations, file search. ocade.in sends them as a task
with the scope ["do:NAME"] and its values as JSON in the goal; the tray and command line call the same functions."""

from __future__ import annotations

import json

from . import automations, index, journal, permissions, race, skills, stop, undo


def _undo(token: str, task: dict, v: dict) -> str:
    return undo.undo(str(v["task"]), int(v["step"]) if v.get("step") else None)


def _timeline(token: str, task: dict, v: dict) -> str:
    rows = [{"task": e["task"], "step": e["step"], "at": e["at"], "agent": e["agent"], "action": e["action"], "files": [f["path"] for f in e["files"]],
             "before": e["before"], "after": e["after"], "forever": e["forever"], "undone": bool(e.get("undone"))} for e in undo.timeline(60)]
    while len(json.dumps(rows)) > 7000:  # a result holds 8,000 characters
        rows = rows[: len(rows) * 3 // 4]
    return json.dumps(rows)


def run_skill(token: str, task: dict, v: dict) -> tuple[str, str]:
    """Runs a saved skill. When a step does not fit the screen any more, the model finishes it from there; without
    internet it says exactly where it stopped."""
    from .agent import Agent

    skill = skills.get(str(v.get("id", "")))
    if skill is None:
        return "failed", "This skill is not on this computer any more."
    goal = skill["name"] + (f" with {json.dumps(v['values'], ensure_ascii=False)}" if v.get("values") else "")
    agent = Agent(token, task["id"], goal)
    if agent.journal.load():  # OCADE restarted while it ran: the planner goes on, nothing is played twice
        return agent.go() if token else ("failed", "OCADE restarted while this skill ran. It was not run a second time.")
    outcome, hint = agent.play(skill, v.get("values") or {})
    agent.journal.done()
    if outcome:
        return outcome
    if not token:
        return "failed", hint.strip()
    agent.contents = [{"role": "user", "parts": [{"text": f"Goal: {agent.goal}{hint}"}]}]
    status, result = agent.loop()
    agent.journal.done()
    return status, result


def _teach(token: str, task: dict, v: dict) -> str:
    from . import teach

    if v.get("stop"):
        skill = teach.finish(str(v.get("name") or "New skill"))
        return json.dumps({"id": skill["id"], "name": skill["name"], "steps": len(skill["steps"]), "params": skill["params"]})
    if v.get("cancel"):
        teach.cancel()
        return "Recording cancelled. Nothing was saved."
    return teach.start(str(v.get("url") or ""))


def _automation(token: str, task: dict, v: dict) -> str:
    if v.get("remove"):
        return "Removed." if automations.remove(str(v["remove"])) else "It was already gone."
    if "on" in v:
        return ("On." if v["on"] else "Off.") if automations.switch(str(v["id"]), v["on"] is True) else "It was already gone."
    if skills.get(str(v.get("skill"))) is None:
        raise ValueError("Choose a skill that is saved on this computer.")
    item = automations.add(str(v["skill"]), str(v.get("name") or "Automation"), v.get("when") or {}, v.get("values"))
    return f"Saved: {automations.words(item['when'])}. It is off until you switch it on."


def _index(token: str, task: dict, v: dict) -> str:
    index.set_folders([str(f) for f in v.get("folders") or []][:10])
    read = index.refresh()
    return f"Your private index holds {index.stats()['files']} files ({read} read now). It stays on this computer."


def _import(token: str, task: dict, v: dict) -> tuple[str, str]:
    skill, found = skills.imported(v.get("skill") or {})
    if found:
        return "failed", "This skill was not added:\n" + "\n".join("- " + f for f in found)
    return "done", f"Added “{skill['name']}”. It can: " + "; ".join(skills.permissions(skill))


def _export(token: str, task: dict, v: dict) -> str:
    skill = skills.get(str(v.get("id", "")))
    if skill is None:
        raise ValueError("This skill is not on this computer any more.")
    data = skills.exported(skill)
    text = json.dumps({"skill": data, "permissions": skills.permissions(skill), "problems": skills.scan(data)}, ensure_ascii=False)
    if len(text) > 7900:
        raise ValueError("This skill is too long to share by link.")
    return text


def _race(token: str, task: dict, v: dict) -> tuple[str, str]:
    from .agent import Agent

    def attempt(method: str, goal: str, name: str) -> tuple[str, str]:
        agent = Agent(token, task["id"], goal, role="Worker 1" if method == "files" else "Worker 2")
        return agent.go()

    journal.clear(task["id"])  # after a restart both start afresh: their copies of the folder are gone
    return race.run(task["id"], str(v["goal"]), attempt)


ACTIONS = {
    "undo": _undo, "timeline": _timeline, "skill": run_skill, "teach": _teach, "automation": _automation, "index": _index, "import": _import, "export": _export, "race": _race,
    "ask": lambda _t, _k, v: index.answer(str(v["question"])),
    "reveal": lambda _t, _k, v: index.reveal(str(v["path"])),
    "forget": lambda _t, _k, v: "Deleted." if skills.remove(str(v["id"])) else "It was already gone.",
    "settings": lambda _t, _k, v: permissions.open_settings(str(v["name"])),
}


def do(token: str, task: dict, name: str) -> tuple[str, str]:
    action = ACTIONS.get(name)
    if action is None:
        return "failed", "This Companion is too old for that. Update it and try again."
    try:
        out = action(token, task, {"goal": task["goal"]} if name == "race" else json.loads(task["goal"]))
    except stop.Stopped:
        raise
    except Exception as error:  # health: allow BLE001 -- the person sees why instead of a task that never ends
        return "failed", str(error) or type(error).__name__
    return out if isinstance(out, tuple) else ("done", out)
