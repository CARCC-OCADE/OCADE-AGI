"""Saved skills: a job OCADE solved once (or watched the person do once) runs again with no model and no internet.

A skill is its steps, with blanks to fill in (`{{name}}`) and the window each step expects. Before a step the screen
is compared with that window; when it differs, or a step fails, the planner takes over from exactly there. When an
app's layout changed, the control is found again by name and role, the skill is corrected and the person is told."""

from __future__ import annotations

import difflib
import json
import re
import threading
import time
import uuid

from . import client, guard, secrets

LOOK = {"read_screen", "screenshot", "list_files", "read_file", "plan", "wait"}  # a replay does not need these
BLIND = {"click", "scroll"}  # depend on the screen at that moment: a job that used one is not saved
MAX_SKILLS = 200
BLANK = re.compile(r"\{\{([\w -]{1,40})\}\}")
_lock = threading.Lock()


def key(goal: str) -> str:
    """The same request, however it is spaced or punctuated."""
    return " ".join(re.sub(r"[^\w\s./\\:-]", " ", goal.lower()).split())


def _path():
    return client.config_dir() / "skills.json"


def _load() -> dict:
    try:
        data = json.loads(_path().read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return _from_memory()


def _from_memory() -> dict:
    """Routines saved by earlier versions (memory.json) become skills."""
    try:
        old = json.loads((client.config_dir() / "memory.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    made = {}
    for goal, routine in (old.items() if isinstance(old, dict) else ()):
        if isinstance(routine, dict) and routine.get("steps"):
            skill = new(goal[:80], [{"name": n, "args": a} for n, a in routine["steps"]], goal=goal, summary=routine.get("summary", "done"))
            made[skill["id"]] = skill
    return made


def _save(data: dict) -> None:
    temporary = _path().with_suffix(".tmp")
    temporary.write_text(json.dumps(data), encoding="utf-8")
    temporary.replace(_path())


def new(name: str, steps: list[dict], params: list[dict] | None = None, goal: str = "", summary: str = "", source: str = "learned") -> dict:
    return {"id": uuid.uuid4().hex[:16], "name": name.strip()[:80] or "Skill", "goal": key(goal), "summary": summary or "done",
            "params": params or [], "steps": steps, "source": source, "made": time.time(), "runs": 0, "repairs": []}


def all_skills() -> list[dict]:
    with _lock:
        return sorted(_load().values(), key=lambda s: -s.get("made", 0))


def get(skill_id: str) -> dict | None:
    with _lock:
        return _load().get(skill_id)


def put(skill: dict) -> dict:
    with _lock:
        data = _load()
        data[skill["id"]] = skill
        for old in sorted(data.values(), key=lambda s: s.get("made", 0))[:-MAX_SKILLS]:
            del data[old["id"]]
        _save(data)
    return skill


def remove(skill_id: str) -> bool:
    with _lock:
        data = _load()
        found = data.pop(skill_id, None)
        _save(data)
    return found is not None


def for_goal(goal: str) -> dict | None:
    wanted = key(goal)
    return next((s for s in all_skills() if wanted and s.get("goal") == wanted and s["steps"] and not s["params"]), None)


def learn(goal: str, steps: list[dict], summary: str) -> dict | None:
    """Saves a finished job. None when it is not safe to repeat: it clicked a place on the screen, needed the person,
    or sent, paid or deleted something."""
    kept = [{k: s[k] for k in ("name", "args", "window", "role") if s.get(k)} | {"name": s["name"], "args": s["args"]}
            for s in steps if s["ok"] and s["name"] not in LOOK]
    if not kept or any(s["name"] in BLIND or s["name"] in ("hand_over", "ask_person") for s in kept) or any(s.get("kind") for s in steps):
        return None
    if secrets.holds_secret(json.dumps(kept)):
        return None
    old = for_goal(goal)
    skill = new(goal[:80], kept, goal=goal, summary=summary)
    if old:
        skill.update(id=old["id"], name=old["name"])
    return put(skill)


# ---------- blanks ----------
def blanks(steps: list[dict]) -> list[str]:
    return list(dict.fromkeys(BLANK.findall(json.dumps(steps, ensure_ascii=False))))


def fill(value, given: dict):
    """The steps with every blank filled in. A blank inside a command is refused by `problems`, not quoted here."""
    if isinstance(value, str):
        return BLANK.sub(lambda m: str(given.get(m[1], m[0])), value)
    if isinstance(value, dict):
        return {k: fill(v, given) for k, v in value.items()}
    return [fill(v, given) for v in value] if isinstance(value, list) else value


def with_defaults(skill: dict, given: dict) -> dict:
    return {p["name"]: str(given.get(p["name"]) or p.get("default", "")) for p in skill["params"]}


# ---------- self-repair ----------
def _similar(a: str, b: str) -> float:
    a, b = a.lower().strip(), b.lower().strip()
    words = set(re.findall(r"\w+", a)), set(re.findall(r"\w+", b))
    shared = len(words[0] & words[1]) / max(1, min(len(words[0]), len(words[1]))) if all(words) else 0
    return max(difflib.SequenceMatcher(None, a, b).ratio(), 0.85 * shared)


def repair(step: dict, controls: list[tuple[str, str]]) -> dict | None:
    """The same step aimed at the control that took over, found by name and role. None unless one control is clearly
    the match, and never one that pays, deletes, sends or the like when the old one did not."""
    field = "target" if step["name"] == "browser" else "name"
    wanted, role = str(step["args"].get(field, "")), str(step.get("role") or step["args"].get("kind") or "").lower()
    ranked = sorted(((_similar(wanted, name), name, kind) for kind, name in controls if name and (not role or kind.lower() == role)), reverse=True)
    if not ranked or ranked[0][0] < 0.6 or (len(ranked) > 1 and ranked[1][1] != ranked[0][1] and ranked[0][0] - ranked[1][0] < 0.08):
        return None
    name = ranked[0][1]
    if guard.label_kind(name) != guard.label_kind(wanted):
        return None
    return {**step, "args": {**step["args"], field: name}}


def repaired(skill: dict, index: int, step: dict) -> str:
    """Saves a corrected step and returns the sentence the person sees."""
    field = "target" if step["name"] == "browser" else "name"
    old, now = skill["steps"][index]["args"].get(field), step["args"].get(field)
    skill["steps"][index]["args"][field] = now
    skill.setdefault("repairs", []).append({"step": index + 1, "old": old, "new": now, "at": time.time()})
    put(skill)
    return f"The app changed: step {index + 1} now uses “{now}” instead of “{old}”. The skill is corrected."


# ---------- sharing: what a skill may do, in plain words, and a scan before it can run ----------
PLAIN = {"write_file": "Create or change files in your OCADE folder", "create_spreadsheet": "Create spreadsheets in your OCADE folder", "read_file": "Read files in your OCADE folder",
         "office": "Edit Excel or Word files in your OCADE folder", "browser": "Open web pages in a hidden browser", "invoke": "Press buttons and fill fields in apps",
         "launch_app": "Open apps", "open_path": "Open files", "open_folder": "Open folders", "press_keys": "Press keyboard shortcuts", "type_text": "Type text",
         "run_command": "Run commands on your computer", "mcp": "Start a tool server on your computer", "render": "Render with a creative app", "video_edit": "Edit video files in your OCADE folder",
         "focus_window": "Switch between windows", "click": "Click on your screen", "scroll": "Scroll"}


def permissions(skill: dict) -> list[str]:
    said = [PLAIN.get(s["name"], f"Use {s['name']}") for s in skill["steps"]]
    apps = sorted({app for s in skill["steps"] if (app := guard.app_of(s["name"], s["args"], guard.Facts(window=s.get("window", ""))))} - {"command line"})
    return list(dict.fromkeys(said)) + ([f"Apps and sites: {', '.join(apps)}"] if apps else [])


def scan(skill: dict) -> list[str]:
    """Reasons a shared skill must not run. Empty means it passed."""
    from .tools import ACTIONS

    steps = skill.get("steps")
    if not isinstance(steps, list) or not steps or len(steps) > 200:
        return ["It has no steps, or too many."]
    found = []
    for i, step in enumerate(steps, 1):
        name, args = str(step.get("name")), step.get("args")
        if name not in ACTIONS or not isinstance(args, dict):
            found.append(f"Step {i} uses something OCADE does not know: {name[:40]}")
            continue
        if name == "run_command":
            kind = guard.command_kind(str(args.get("command", "")))
            if kind:
                found.append(f"Step {i} has a command that would {guard.WHAT[kind]}")
            if BLANK.search(str(args.get("command", ""))):
                found.append(f"Step {i} puts your text inside a command, which could change what it does")
        elif name == "mcp":
            found.append(f"Step {i} starts a program from the internet")
        if guard.reads_secret(name, args):
            found.append(f"Step {i} touches passwords or keys")
        path = str(args.get("path") or args.get("output") or "")
        if name not in ("open_folder",) and (path.startswith(("/", "~", "\\")) or ".." in path or re.match(r"^[A-Za-z]:", path)):
            found.append(f"Step {i} reaches outside your OCADE folder")
    if secrets.holds_secret(json.dumps(skill)):
        found.append("It contains a password, code or key")
    return found


def exported(skill: dict) -> dict:
    """What a link carries: the steps and blanks, with typed defaults left out so nothing personal goes along."""
    return {"name": skill["name"], "params": [{"name": p["name"], "label": p.get("label", p["name"])} for p in skill["params"]], "steps": skill["steps"]}


def imported(data: dict) -> tuple[dict | None, list[str]]:
    """A shared skill, saved only when the scan found nothing."""
    found = scan(data)
    if found:
        return None, found
    params = [{"name": str(p.get("name", ""))[:40], "label": str(p.get("label", ""))[:80]} for p in (data.get("params") or [])[:20] if isinstance(p, dict)]
    steps = [{k: s[k] for k in ("name", "args", "window", "role") if k in s} for s in data["steps"]]
    return put(new(str(data.get("name", "Shared skill")), steps, params, source="shared")), []
