"""Muscle memory: a goal OCADE has already finished runs again from its saved steps, with no model call.

Only routines that do not depend on what the screen looked like are kept: file and app tools, launching,
shortcuts, typing and controls invoked by name. A routine that clicked a screen position or needed a
screenshot is not saved, because replaying it blind could click the wrong thing. If any replayed step
fails, the routine is forgotten and the planner takes over from where the replay stopped."""

from __future__ import annotations

import json
import re
import threading

from . import client

# Steps that only look; a replay does not need them.
LOOK = {"read_screen", "screenshot", "list_files", "read_file"}
# Steps whose effect depends on the screen at that moment; a routine that used one is not saved.
BLIND = {"click", "scroll"}
MAX_ROUTINES = 200
_lock = threading.Lock()


def key(goal: str) -> str:
    """The same request, however it is spaced or punctuated."""
    return " ".join(re.sub(r"[^\w\s./\\:-]", " ", goal.lower()).split())


def _path():
    return client.config_dir() / "memory.json"


def _load() -> dict:
    try:
        data = json.loads(_path().read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(data: dict) -> None:
    _path().write_text(json.dumps(data), encoding="utf-8")


def recall(goal: str) -> dict | None:
    with _lock:
        routine = _load().get(key(goal))
    return routine if isinstance(routine, dict) and routine.get("steps") else None


def learn(goal: str, steps: list[tuple[str, dict]], summary: str) -> bool:
    """Saves a finished goal's steps. Returns False when the routine is not safe to replay."""
    kept = [(name, args) for name, args in steps if name not in LOOK]
    if not kept or any(name in BLIND for name, _ in kept):
        return False
    with _lock:
        data = _load()
        data[key(goal)] = {"steps": [[name, args] for name, args in kept], "summary": summary}
        while len(data) > MAX_ROUTINES:
            data.pop(next(iter(data)))
        _save(data)
    return True


def forget(goal: str) -> None:
    with _lock:
        data = _load()
        if data.pop(key(goal), None) is not None:
            _save(data)
