"""Race mode: two ways of doing a hard job run at the same time on separate copies of the OCADE folder. The first
result that passes the checks is kept, the other is thrown away, and the faster way is tried first next time."""

from __future__ import annotations

import json
import shutil
import tempfile
import threading
import time
from pathlib import Path

from . import client, stop, tools, undo

METHODS = {
    "files": "Use files and commands: write_file, create_spreadsheet, video_edit, run_command with scripts. Do not use apps or web pages.",
    "apps": "Use app automation: office, browser, render. Do not write scripts.",
}
_lock = threading.Lock()


def _path() -> Path:
    return client.config_dir() / "race.json"


def kind_of(goal: str) -> str:
    """A rough kind of job, so what was learned about one report helps the next."""
    low = goal.lower()
    for kind, words in {"spreadsheet": ("excel", "spreadsheet", "xlsx", "csv", "table"), "document": ("word", "docx", "report", "letter", "pdf"), "video": ("video", "mp4", "clip"),
                        "web": ("web", "site", "page", "online", "search")}.items():
        if any(w in low for w in words):
            return kind
    return "other"


def learned() -> dict:
    try:
        return json.loads(_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def order(goal: str) -> list[str]:
    times = learned().get(kind_of(goal), {})
    return sorted(METHODS, key=lambda m: times.get(m, {}).get("average", 1e9))


def remember(goal: str, method: str, seconds: float) -> None:
    with _lock:
        data = learned()
        entry = data.setdefault(kind_of(goal), {}).setdefault(method, {"wins": 0, "average": seconds})
        entry["wins"] += 1
        entry["average"] = round(entry["average"] + (seconds - entry["average"]) / entry["wins"], 2)
        _path().write_text(json.dumps(data), encoding="utf-8")


def _merge(copy: Path, before: dict[str, tuple[int, int]], target: Path) -> list[str]:
    """Moves what the winner made or changed into the real folder."""
    changed = []
    for path in copy.rglob("*"):
        name = path.relative_to(copy).as_posix()
        if path.is_file() and not name.startswith("receipts/") and before.get(name) != (path.stat().st_mtime_ns, path.stat().st_size):
            (target / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target / name)
            changed.append(name)
    return changed


def run(task_id: str, goal: str, attempt) -> tuple[str, str]:
    """`attempt(method, instruction, racer id)` does the job with one method and returns (status, result)."""
    root = tools.workspace()
    done = threading.Condition()
    results: dict[str, tuple[str, str, float]] = {}
    methods = order(goal)
    with tempfile.TemporaryDirectory(prefix="ocade-race-", ignore_cleanup_errors=True) as folder:
        copies, before = {}, {}
        for method in methods:
            copies[method] = Path(folder) / method
            shutil.copytree(root, copies[method], ignore=shutil.ignore_patterns("receipts"))
            before[method] = {p.relative_to(copies[method]).as_posix(): (p.stat().st_mtime_ns, p.stat().st_size) for p in copies[method].rglob("*") if p.is_file()}

        def racer(method: str) -> None:
            name = f"{task_id}-{method}"
            stop.bind(name)
            if task_id in tools.QUIET:  # "only in the background" holds for both ways
                tools.QUIET.add(name)
            tools.use_copy(copies[method])
            tools.set_agent(f"Race {method}", "#06b6d4" if method == "files" else "#f97316", background=True)
            began = time.monotonic()
            try:
                status, result = attempt(method, f"{goal}\n\nMethod for this attempt: {METHODS[method]}", name)
            except stop.Stopped:
                status, result = "cancelled", "stopped"
            except Exception as error:  # health: allow BLE001 -- one method failing must not end the race
                status, result = "failed", f"{type(error).__name__}: {error}"
            finally:
                tools.use_copy(None)
                tools.set_agent("", "")
                tools.QUIET.discard(name)
            with done:
                results[method] = (status, result, time.monotonic() - began)
                done.notify_all()

        threads = [threading.Thread(target=racer, args=(m,), daemon=True) for m in methods]
        for thread in threads:
            thread.start()
        winner = None
        try:
            with done:
                while winner is None and len(results) < len(methods):
                    done.wait(0.05)
                    stop.check()
                    winner = next((m for m, r in results.items() if r[0] == "done"), None)
        finally:
            for method in methods:
                if method != winner:
                    stop.cancel(f"{task_id}-{method}")
            for thread in threads:
                thread.join(5)
            for method, thread in zip(methods, threads):
                if not thread.is_alive():  # one still busy with a slow call must find itself stopped when it returns
                    stop.forget(f"{task_id}-{method}")
        if winner is None:
            return "failed", "Neither way worked. " + " ".join(f"{m}: {r[1]}" for m, r in results.items())
        remember(goal, winner, results[winner][2])
        with undo.Change(task_id, 1, "run_command", {}, role=f"Race {winner}"):  # so the whole result can be undone
            files = _merge(copies[winner], before[winner], root)
    return "done", f"{results[winner][1]}\nRace: the {winner} way finished first in {results[winner][2]:.1f} s and passed the checks." + (f" Files: {', '.join(files)}." if files else "")
