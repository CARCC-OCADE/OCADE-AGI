"""Checks the real result before a task may say "done": the files are there and open, values were saved, and
something that was sent was looked at afterwards. The model's own word is not enough."""

from __future__ import annotations

import re
import zipfile
from pathlib import Path

from . import guard, tools

OUTPUTS = {"write_file": "path", "create_spreadsheet": "path", "video_edit": "output", "render": "output"}
SUFFIXES = {"create_spreadsheet": (".xlsx",), "office": (".xlsx", ".docx", ".pdf")}
BLIND = {"invoke", "click", "type_text", "press_keys", "mcp"}  # what these did shows only when somebody looks
TROUBLE = re.compile(r"\b(error|invalid|incorrect|failed|failure|already exists|required|try again|denied|unable|sorry|could ?n[o']t|can ?not|can't)\b", re.IGNORECASE)
LOOKS = {"read_screen", "browser", "read_file", "list_files", "screenshot", "run_command", "office", "mcp"}


def _find(name: str, value: str) -> Path | None:
    for suffix in ("", *SUFFIXES.get(name, ())):
        try:
            path = tools.inside(str(value) + suffix)
        except ValueError:
            return None
        if path.is_file():
            return path
    return None


def _broken(path: Path) -> str:
    """Why a file is not usable, or ""."""
    if path.stat().st_size == 0:
        return "is empty"
    if path.suffix.lower() in (".xlsx", ".docx", ".pptx", ".xlsm"):
        if not zipfile.is_zipfile(path):
            return "is not a valid Office file"
        with zipfile.ZipFile(path) as archive:
            if archive.testzip():
                return "is damaged"
    if path.suffix.lower() == ".pdf" and not path.read_bytes()[:5].startswith(b"%PDF"):
        return "is not a valid PDF"
    return ""


def problems(steps: list[dict]) -> list[str]:
    """What is not as the finished steps claim. Each step: {"name", "args", "ok", "kind"}."""
    found, removed = [], any(s["name"] in ("run_command", "mcp") for s in steps)
    for step in steps:
        name, args = step["name"], step["args"]
        if not step["ok"] or name not in OUTPUTS or not args.get(OUTPUTS[name]):
            continue
        value = str(args[OUTPUTS[name]])
        path = _find(name, value)
        if path is None:
            if not removed:  # a later command may have moved or renamed it on purpose
                found.append(f"{value} does not exist")
        elif name != "write_file" and (why := _broken(path)):
            found.append(f"{value} {why}")
    sent = [i for i, s in enumerate(steps) if s["ok"] and s.get("kind") in ("send", "pay", "password", "delete")]
    if sent and not any(s["ok"] and s["name"] in LOOKS and not s.get("kind") for s in steps[sent[-1] + 1:]):
        found.append(f"nobody looked at the result after the last {steps[sent[-1]]['kind']} step; read the screen or page to see that it worked")
    return found


def unseen(steps: list[dict], page: str, before: str | None, expect: list[str]) -> str:
    """Why a finish sent in the same reply as its own steps does not count, or "". The model has not seen what those
    steps did, so OCADE looks for it: after the last press the page must show words the model named beforehand, words
    that were not there just before that press, and no new sign of trouble. Anything less goes back to the model."""
    serious = any(s.get("kind") in guard.FATAL_KINDS for s in steps)
    if not serious and not changed_page(steps) and not any(s["name"] in BLIND for s in steps):
        return ""
    look_first = "you have not seen what these steps did. Look at the results, then finish"
    if serious or any(s["name"] in BLIND for s in steps) or len(steps) < 2:
        return look_first
    press, look = steps[-2:]
    pressed = changed_page([press]) and (press["args"].get("action") == "click" or press["args"].get("submit"))
    # Reading one field would only give back what was typed into it.
    if not expect or before is None or not pressed or look["name"] != "browser" or look["args"].get("action") != "read" or look["args"].get("target"):
        return look_first
    was, now = _plain(before), _plain(page)
    for words in map(_plain, expect):
        if words not in now:
            return f"the page does not show {words!r}"
        if words in was:
            return f"{words!r} was on the page before the last press, so it proves nothing"
    if set(TROUBLE.findall(now)) - set(TROUBLE.findall(was)):
        return "the page may be reporting a problem; read it"
    return ""


def changed_page(steps: list[dict]) -> bool:
    return any(s["name"] == "browser" and s["args"].get("action") in ("click", "fill") for s in steps)


def _plain(text: str) -> str:
    return " ".join(text.split()).casefold()
