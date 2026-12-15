"""Team mode: a leader splits a big goal, workers carry out the parts, an advisor rescues a failed part and a
monitor checks the whole result.

Parts that only make files run at the same time. Parts that use the screen take turns on the one mouse and
keyboard (tools.INPUT), so agents never fight over the cursor. Each agent has its own cursor colour, which
the floating bubble draws next to the pointer while that agent acts."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

from . import tools
from .agent import work
from .client import ApiError, call

COLOURS = {"Leader": "#2a4bd7", "Monitor": "#f59e0b", "Advisor": "#8b5cf6",
           "Worker 1": "#10b981", "Worker 2": "#ec4899", "Worker 3": "#06b6d4", "Worker 4": "#84cc16", "Worker 5": "#f97316"}
MAX_PARTS = 5


def _agent(role: str, token: str, task_id: str, goal: str, log, screen: bool = True) -> tuple[str, str]:
    """A part that uses the screen holds the mouse and keyboard for its whole run, so two agents never
    interleave clicks in different windows; file-only parts run alongside it."""
    tools.set_agent(role, COLOURS.get(role, "#2a4bd7"))
    try:
        if screen:
            with tools.INPUT:
                return work(token, task_id, goal, log=log, role=role)
        return work(token, task_id, goal, log=log, role=role)
    finally:
        tools.set_agent("", "")


def run_team(token: str, task: dict, log=print) -> tuple[str, str]:
    try:
        parts = call("plan", {"task_id": task["id"], "goal": task["goal"]}, token).get("parts") or []
    except ApiError as error:
        if error.code.startswith("task_"):
            return "cancelled", "cancelled from ocade.in"
        parts = []
    parts = [p for p in parts if str(p.get("goal", "")).strip()][:MAX_PARTS]
    if len(parts) < 2:  # nothing to split: one agent does it all
        return work(token, task["id"], task["goal"], log=log)
    call("report", {"task_id": task["id"], "entry": {"step": 0, "action": "plan", "ok": True,
                                                     "note": f"Leader · Split into {len(parts)} parts",
                                                     "output": "; ".join(p["goal"] for p in parts)[:300]}}, token)
    roles = [f"Worker {i + 1}" for i in range(len(parts))]
    with ThreadPoolExecutor(max_workers=len(parts)) as pool:
        futures = [pool.submit(_agent, role, token, task["id"], str(p["goal"]), log, p.get("screen") is not False)
                   for role, p in zip(roles, parts)]
        outcomes = [f.result() for f in futures]
    if any(status == "cancelled" for status, _ in outcomes):
        return "cancelled", "cancelled from ocade.in"
    for i, (role, part, (status, result)) in enumerate(zip(roles, parts, outcomes)):
        if status == "failed":
            outcomes[i] = _agent("Advisor", token, task["id"],
                                 f"{role} could not finish this part: {part['goal']}\nIt reported: {result}\n"
                                 "Find another way to get this part done.", log)
            if outcomes[i][0] == "cancelled":
                return outcomes[i]
    summary = "\n".join(f"- {role}: {result}" for role, (_, result) in zip(roles, outcomes))
    return _agent("Monitor", token, task["id"],
                  f"Check that this whole goal is done, fix any gap, then finish with a short summary.\n"
                  f"Goal: {task['goal']}\nWhat the workers reported:\n{summary}", log)
