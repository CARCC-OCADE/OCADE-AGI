"""Swarm mode: three leads and up to ten workers share one computer without getting in each other's way.

- Supervisor: splits the goal into parts, each naming the files, apps or windows it uses.
- Advisor: before anything runs, orders parts that share a resource so they never touch it at once; after a
  part fails, it tries another way to finish that part.
- Monitor: checks the whole result at the end and fixes any gap.
- Workers 1-10: one part each, all at the same time.

Conflicts are prevented by locks, not by luck. A part holds a lock on every resource it names for its whole
run (taken in sorted order, so two parts can never wait on each other). Agents never touch the person's own
mouse or keyboard: they act through invoke, office, browser and file tools in the background. Each agent has
its own coloured cursor, which the floating bubble animates to the control that agent works on."""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack

from . import tools
from .agent import work
from .client import ApiError, call

LEADS = {"Supervisor": "#2a4bd7", "Advisor": "#8b5cf6", "Monitor": "#f59e0b"}
WORKER_COLOURS = ("#10b981", "#ec4899", "#06b6d4", "#84cc16", "#f97316",
                  "#ef4444", "#14b8a6", "#a855f7", "#eab308", "#3b82f6")
COLOURS = LEADS | {f"Worker {i + 1}": colour for i, colour in enumerate(WORKER_COLOURS)}
MAX_PARTS = len(WORKER_COLOURS)


def _key(name) -> str:
    return str(name).strip().lower()


class Locks:
    """One lock per named resource, created on first use. Names are compared case-insensitively."""

    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._locks: dict[str, threading.Lock] = {}

    def hold(self, names) -> ExitStack:
        stack = ExitStack()
        for name in sorted({_key(n) for n in names if _key(n)}):
            with self._guard:
                lock = self._locks.setdefault(name, threading.Lock())
            stack.enter_context(lock)
        return stack


def shared(parts: list[dict]) -> dict[str, list[int]]:
    """The Advisor's review: each resource that more than one part uses, with those parts' numbers."""
    users: dict[str, list[int]] = {}
    for i, part in enumerate(parts):
        for name in {_key(n) for n in part.get("uses") or [] if _key(n)}:
            users.setdefault(name, []).append(i + 1)
    return {name: who for name, who in sorted(users.items()) if len(who) > 1}


def _agent(role: str, token: str, task_id: str, goal: str, log, screen: bool = True,
           locks: Locks | None = None, uses=()) -> tuple[str, str]:
    """Agents work in the background (invoke, office, browser, files), so they all run at once. Only when the
    person allows the real mouse does a screen part hold it for its whole run, so clicks never interleave."""
    real = tools.real_mouse_allowed()
    tools.set_agent(role, COLOURS.get(role, "#2a4bd7"), background=not real)
    try:
        with (locks or Locks()).hold(uses):
            if screen and real:
                with tools.INPUT:
                    return work(token, task_id, goal, log=log, role=role)
            return work(token, task_id, goal, log=log, role=role)
    finally:
        tools.set_agent("", "")


def _note(token: str, task_id: str, role: str, note: str, output: str = "") -> None:
    try:
        call("report", {"task_id": task_id, "entry": {"step": 0, "action": "plan", "ok": True,
                                                      "note": f"{role} · {note}", "output": output[:300]}}, token)
    except ApiError:
        pass  # a lost progress note must not stop the swarm


def _parts(token: str, task: dict) -> list[dict] | None:
    """The Supervisor's plan, or None when the task was cancelled while planning."""
    try:
        parts = call("plan", {"task_id": task["id"], "goal": task["goal"]}, token).get("parts") or []
    except ApiError as error:
        if error.code.startswith("task_"):
            return None
        parts = []
    return [p for p in parts if str(p.get("goal", "")).strip()][:MAX_PARTS]


def _review(parts: list[dict]) -> list[str]:
    review = [f"{name}: parts {', '.join(map(str, who))} take turns" for name, who in shared(parts).items()]
    screen_parts = [i + 1 for i, p in enumerate(parts) if p.get("screen") is not False]
    if len(screen_parts) > 1 and tools.real_mouse_allowed():
        review.append(f"mouse and keyboard: parts {', '.join(map(str, screen_parts))} take turns")
    return review


def run_team(token: str, task: dict, log=print) -> tuple[str, str]:
    parts = _parts(token, task)
    if parts is None:
        return "cancelled", "cancelled from ocade.in"
    if len(parts) < 2:  # nothing to split: one agent does it all
        return work(token, task["id"], task["goal"], log=log)
    _note(token, task["id"], "Supervisor", f"Split into {len(parts)} parts", "; ".join(p["goal"] for p in parts))
    review = _review(parts)
    _note(token, task["id"], "Advisor", f"Ordered {len(review)} shared resources" if review else "No conflicts",
          "; ".join(review))
    roles = [f"Worker {i + 1}" for i in range(len(parts))]
    locks = Locks()
    with ThreadPoolExecutor(max_workers=len(parts)) as pool:
        futures = [pool.submit(_agent, role, token, task["id"], str(p["goal"]), log, p.get("screen") is not False,
                               locks, p.get("uses") or ()) for role, p in zip(roles, parts)]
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
