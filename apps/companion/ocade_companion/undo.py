"""Backups before every change, so one click puts a task's files back.

Before a file is written its old bytes go into the backup store (named by their SHA-256, so the same content is
kept once). A command may change anything in the workspace, so the whole workspace is compared around it. What
cannot be taken back, such as a sent message, is recorded as such and shown to the person before and after."""

from __future__ import annotations

import hashlib
import json
import shutil
import threading
import time
from pathlib import Path

from . import client, secrets, tools

MAX_FILE = 200 * 1024 * 1024
KEEP_DAYS = 30
WRITES = {"write_file": "path", "create_spreadsheet": "path", "office": "path", "video_edit": "output", "render": "output", "screenshot": "path"}
SUFFIX = {"create_spreadsheet": ".xlsx", "screenshot": ".png"}
WIDE = {"run_command", "mcp", "render"}  # may change any file in the workspace
FOREVER = {"send": "A message or upload that was sent cannot be taken back.", "pay": "A payment cannot be taken back here. Contact the seller.",
           "delete": "Something deleted outside the OCADE workspace may not come back. Check the app's own trash.",
           "password": "A changed password stays changed.", "admin": "System settings changed by a command stay changed."}
_lock = threading.RLock()


def _store() -> Path:
    path = client.config_dir() / "backups"
    path.mkdir(exist_ok=True)
    return path


def _log(task_id: str) -> Path:
    return _store() / (client.safe_name(task_id) + ".jsonl")


def _digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as handle:
        while block := handle.read(1 << 20):
            h.update(block)
    return h.hexdigest()


def _keep(path: Path) -> str:
    """Copies a file's bytes into the store; returns their name, or "" for a missing, locked or very large file."""
    try:
        if not path.is_file() or path.stat().st_size > MAX_FILE:
            return ""
        name = _digest(path)
        target = _store() / name
        if not target.exists():
            temporary = target.with_suffix(f".{threading.get_ident()}.tmp")
            shutil.copyfile(path, temporary)
            temporary.replace(target)
        return name
    except OSError:  # locked by the app that has it open (Excel's ~$ files), or gone again
        return ""


_seen: dict[str, tuple[int, int, str]] = {}


def _snapshot(root: Path) -> dict[str, str]:
    """Every workspace file with the backup of its bytes. Unchanged files (same size and time) are not read again."""
    found = {}
    for path in root.rglob("*"):
        relative = path.relative_to(root).as_posix()
        if relative.startswith("receipts/") or path.is_symlink() or not path.is_file():
            continue
        try:
            stat = path.stat()
        except OSError:
            continue  # deleted while looking
        known = _seen.get(str(path))
        if known is None or known[:2] != (stat.st_mtime_ns, stat.st_size) or (known[2] and not (_store() / known[2]).exists()):
            known = (stat.st_mtime_ns, stat.st_size, _keep(path))
            _seen[str(path)] = known
        found[relative] = known[2]
    return found


class Change:
    """`with Change(task, step, name, args) as change:` around an action; `change.kind` marks one that cannot be undone."""

    def __init__(self, task_id: str, step: int, name: str, args: dict, kind: str = "", role: str = ""):
        self.task, self.step, self.name, self.args, self.kind, self.role = task_id, step, name, args, kind, role
        self.root = tools.workspace().resolve()
        self.files: list[dict] = []
        self.before = self.after = ""

    def __enter__(self) -> Change:
        with _lock:
            self._wide = _snapshot(self.root) if self.name in WIDE else None
            self._path = self._target()
            self._old = _keep(self._path) if self._path else ""
            self._existed = bool(self._path and self._path.is_file())
        return self

    def _target(self) -> Path | None:
        value = self.args.get(WRITES.get(self.name, "")) if self.name != "office" or self.args.get("action") not in ("get", "read", "open") else None
        if not value:
            return None
        suffix = SUFFIX.get(self.name, "")
        if self.name == "office" and "." not in str(value).rsplit("/", 1)[-1]:
            suffix = ".docx" if self.args.get("app") == "word" else ".xlsx"
        try:
            return tools.inside(value if str(value).endswith(suffix) else str(value) + suffix)
        except ValueError:
            return None

    def __exit__(self, *_exc) -> None:
        with _lock:
            if self._wide is not None:
                now = _snapshot(self.root)
                for name in sorted(self._wide.keys() | now.keys()):
                    if self._wide.get(name) != now.get(name):
                        self._add(name, self._wide.get(name), now.get(name))
            elif self._path and (self._existed or self._path.is_file()):
                new = _keep(self._path)
                if new != self._old or not self._existed:
                    self._add(self._path.relative_to(self.root).as_posix(), self._old if self._existed else None, new)
            if tools.on_copy():
                return  # a race works on a throwaway copy; what the winner brings back is recorded then
            if not (self.files or self.kind in FOREVER or self.before or self.after):
                return
            # Agents count their own steps: a number already used would undo another agent's step along with this one.
            step = max(self.step, 1 + max((e["step"] for e in entries(self.task)), default=0))
            entry = {"step": step, "at": time.time(), "agent": self.role, "action": self.name, "root": str(self.root), "files": self.files,
                     "before": secrets.mask(self.before)[:500], "after": secrets.mask(self.after)[:500], "forever": FOREVER.get(self.kind, "")}
            with _log(self.task).open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(entry) + "\n")

    def _add(self, path: str, old: str | None, new: str | None) -> None:
        # old/new: None is "no such file"; "" is a file too large to keep.
        self.files.append({"path": path, "old": old, "new": new})


def entries(task_id: str) -> list[dict]:
    try:
        lines = _log(task_id).read_text(encoding="utf-8").splitlines()
    except OSError:
        return []
    found = []
    for line in lines:
        try:
            found.append(json.loads(line))
        except ValueError:
            continue  # cut off by a crash: the other steps can still be undone
    return found


def summary(task_id: str) -> dict:
    """For the task card: how many changes can be undone, and what cannot."""
    found = [e for e in entries(task_id) if not e.get("undone")]
    return {"undo": sum(1 for e in found if e["files"]), "cannot_undo": sorted({e["forever"] for e in found if e["forever"]})}


def undo(task_id: str, step: int | None = None) -> str:
    """Puts files back as they were before a task, or before one of its steps. A file the person changed since is
    left alone and named, so undo never destroys newer work."""
    with _lock:
        found = entries(task_id)
        restored, skipped, forever = [], [], []
        for entry in reversed(found):
            if entry.get("undone") or (step is not None and entry["step"] != step):
                continue
            if entry["forever"]:
                forever.append(entry["forever"])
            clean = True
            for change in reversed(entry["files"]):
                clean &= _restore(Path(entry["root"]), change, restored, skipped)
            entry["undone"] = clean and bool(entry["files"])
        _log(task_id).write_text("".join(json.dumps(e) + "\n" for e in found), encoding="utf-8")
    lines = [f"Put back {len(set(restored))} file{'' if len(set(restored)) == 1 else 's'}: {', '.join(sorted(set(restored)))}" if restored else "There were no files to put back."]
    if skipped:
        lines.append("Left alone because they changed since, are open in an app or were too large to keep: " + ", ".join(sorted(set(skipped))))
    return "\n".join(lines + sorted(set(forever)))


def _restore(root: Path, change: dict, restored: list, skipped: list) -> bool:
    path = root / change["path"]
    try:
        now = _digest(path) if path.is_file() else None
        if now != change["new"] or change["old"] == "":
            skipped.append(change["path"])
            return False
        if change["old"] is None:
            path.unlink(missing_ok=True)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(_store() / change["old"], path)
    except OSError:  # open in another app right now
        skipped.append(change["path"])
        return False
    restored.append(change["path"])
    return True


def timeline(limit: int = 200) -> list[dict]:
    """Every recorded change of every task, newest first, for the time machine."""
    found = []
    for log in _store().glob("*.jsonl"):
        found += [{"task": log.stem, **e} for e in entries(log.stem)]
    return sorted(found, key=lambda e: -e["at"])[:limit]


def tidy(now: float | None = None) -> None:
    """Drops backups older than KEEP_DAYS and stored bytes no log names any more."""
    now = now or time.time()
    with _lock:
        used: set[str] = set()
        for log in _store().glob("*.jsonl"):
            if now - log.stat().st_mtime > KEEP_DAYS * 86400:
                log.unlink()
                continue
            for entry in entries(log.stem):
                used |= {v for f in entry["files"] for v in (f["old"], f["new"]) if v}
        for path in _store().iterdir():
            if path.suffix != ".jsonl" and path.name not in used and now - path.stat().st_mtime > 86400:
                path.unlink()
        _seen.clear()
