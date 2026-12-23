"""Checks the real result before a task may say "done": the files are there and open, values were saved, and
something that was sent was looked at afterwards. The model's own word is not enough."""

from __future__ import annotations

import zipfile
from pathlib import Path

from . import tools

OUTPUTS = {"write_file": "path", "create_spreadsheet": "path", "video_edit": "output", "render": "output"}
SUFFIXES = {"create_spreadsheet": (".xlsx",), "office": (".xlsx", ".docx", ".pdf")}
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
