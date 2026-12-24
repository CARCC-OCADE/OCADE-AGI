"""Swarm mode: three leads and up to ten workers share one computer without getting in each other's way.

- Supervisor: splits the goal into parts, each naming the files, apps or windows it uses.
- Advisor: before anything runs, orders parts that share a resource so they never touch it at once; while the
  workers run, checks each part as it finishes, and takes over any part that failed while the others keep going.
- Monitor: checks the whole result at the end and fixes any gap.
- Workers 1-10: one part each, all at the same time.

Conflicts are prevented by locks, not by luck. A part holds a lock on every resource it names for its whole
run (taken in sorted order, so two parts can never wait on each other). Agents never touch the person's own
mouse or keyboard: they act through invoke, office, browser and file tools in the background. Each agent has
its own coloured cursor, which the floating bubble animates to the control that agent works on."""

from __future__ import annotations

import threading
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from contextlib import ExitStack

from . import journal, tools
from .agent import work
from .client import ApiError, call

LEADS = {"Supervisor": "#2a4bd7", "Advisor": "#8b5cf6", "Monitor": "#f59e0b"}
WORKER_COLOURS = ("#10b981", "#ec4899", "#06b6d4", "#84cc16", "#f97316",
                  "#ef4444", "#14b8a6", "#a855f7", "#eab308", "#3b82f6")
COLOURS = LEADS | {f"Worker {i + 1}": colour for i, colour in enumerate(WORKER_COLOURS)}
MAX_PARTS = len(WORKER_COLOURS)


# Workbooks are shared, not taken in turns: every office write locks the file for a few milliseconds and merges,
# so parts filling different columns of one sheet run at the same time.
SHARED = (".xlsx", ".xlsm", ".xls", ".ods")
SHARED_APPS = {"excel", "microsoft excel", "libreoffice", "libreoffice calc", "calc"}


def _key(name) -> str:
    key = str(name).strip().lower()
    return "" if key.endswith(SHARED) or key in SHARED_APPS else key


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


def brief(part: dict, task: dict) -> str:
    """A worker's instruction: its own part first, then the goal every agent shares, so each part serves it."""
    return (f"{part['goal']}\nTeam goal shared by every agent: {task['goal']}\n"
            "Do only your part; the other agents do theirs at the same time. Work fast: use files, office, browser or "
            "commands over clicking, and finish as soon as your part is done.")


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
    kept = journal.noted(task["id"])  # after a restart: the same parts, and the finished ones stay done
    parts = kept.get("parts") or _parts(token, task)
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
    outcomes: list = kept.get("outcomes") or [None] * len(parts)
    journal.note(task["id"], {"parts": parts, "outcomes": outcomes})
    # Every worker runs at once. As each finishes, the Advisor checks it at once (the others keep working):
    # a finished part is marked Done, a failed one goes straight to the Advisor to finish another way.
    with ThreadPoolExecutor(max_workers=len(parts) + 1) as pool:
        running = {pool.submit(_agent, role, token, task["id"], brief(p, task), log, p.get("screen") is not False,
                               locks, p.get("uses") or ()): i for i, (role, p) in enumerate(zip(roles, parts)) if not (outcomes[i] and outcomes[i][0] == "done")}
        rescued: set[int] = set()
        while running:
            done, _ = wait(running, return_when=FIRST_COMPLETED)
            for future in done:
                i = running.pop(future)
                status, result = future.result()
                outcomes[i] = (status, result)
                journal.note(task["id"], {"parts": parts, "outcomes": outcomes})
                if status == "failed" and i not in rescued:
                    rescued.add(i)
                    _note(token, task["id"], "Advisor", f"Taking over {roles[i]}'s part", result)
                    running[pool.submit(_agent, "Advisor", token, task["id"],
                                        f"{roles[i]} could not finish this part: {parts[i]['goal']}\nIt reported: {result}\n"
                                        "Find another way to get this part done.", log)] = i
                elif status == "done":
                    finished = sum(1 for o in outcomes if o and o[0] == "done")
                    _note(token, task["id"], roles[i], "Done", result)
                    _note(token, task["id"], "Advisor", f"Checked {roles[i]} ({finished} of {len(parts)} done)", result)
    if any(o[0] == "cancelled" for o in outcomes):
        return "cancelled", "cancelled from ocade.in"
    summary = "\n".join(f"- {role}: {result}" for role, (_, result) in zip(roles, outcomes))
    return _agent("Monitor", token, task["id"],
                  f"Check that this whole goal is done, fix any gap, then finish with a short summary.\n"
                  f"Goal: {task['goal']}\nWhat the workers reported:\n{summary}", log)
