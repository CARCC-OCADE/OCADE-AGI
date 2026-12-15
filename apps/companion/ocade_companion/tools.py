"""The actions a task may take. Files stay inside the OCADE workspace folder."""

from __future__ import annotations

import os
import platform
import subprocess
import time
from pathlib import Path

SYSTEM = platform.system()


_chosen: list[Path] = []


def use_workspace(path: str) -> None:
    """Set by `--workspace`; tasks read and write only inside this folder."""
    _chosen[:] = [Path(path)]


def workspace() -> Path:
    path = _chosen[0] if _chosen else Path.home() / "OCADE Workspace"
    path.mkdir(parents=True, exist_ok=True)
    return path


def inside(relative: str) -> Path:
    root = workspace().resolve()
    target = (root / relative).resolve()
    if target != root and root not in target.parents:
        raise ValueError("path is outside the OCADE workspace")
    target.parent.mkdir(parents=True, exist_ok=True)
    return target


def create_spreadsheet(path: str, sheets: list) -> str:
    from openpyxl import Workbook

    if not sheets:
        raise ValueError("a workbook needs at least one sheet")
    book = Workbook()
    book.remove(book.active)
    used: set[str] = set()
    for sheet in sheets:
        name = str(sheet.get("name") or f"Sheet{len(used) + 1}")[:31]
        for bad in "[]:*?/\\":
            name = name.replace(bad, " ")
        while name in used:
            name = name[:28] + f" {len(used)}"
        used.add(name)
        page = book.create_sheet(name)
        for row in sheet.get("rows") or []:
            page.append([_cell(value) for value in row])
    target = inside(path if path.endswith(".xlsx") else path + ".xlsx")
    book.save(target)
    return f"saved {target.name} with {len(book.sheetnames)} sheets: {', '.join(book.sheetnames)}"


def _cell(value):
    text = str(value)
    try:
        return float(text) if "." in text else int(text)
    except ValueError:
        return text


def write_file(path: str, content: str) -> str:
    target = inside(path)
    target.write_text(content, encoding="utf-8")
    return f"wrote {len(content)} characters to {target.name}"


def read_file(path: str) -> str:
    target = inside(path)
    if target.suffix == ".xlsx":
        from openpyxl import load_workbook

        book = load_workbook(target, read_only=True)
        return "; ".join(f"{s.title}: header + {max(s.max_row - 1, 0)} data rows" for s in book.worksheets)
    return target.read_text(encoding="utf-8", errors="replace")[:6000]


def list_files() -> str:
    root = workspace()
    names = sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())
    return "\n".join(names[:200]) or "(empty)"


def open_path(path: str) -> str:
    target = inside(path)
    if not target.exists():
        raise FileNotFoundError(path)
    if SYSTEM == "Windows":
        os.startfile(target)
    else:
        subprocess.Popen(["open" if SYSTEM == "Darwin" else "xdg-open", str(target)])
    return f"opened {target.name}"


APPS = {
    "Windows": {"notepad": ["notepad.exe"], "calculator": ["calc.exe"], "calc": ["calc.exe"],
                "excel": ["cmd", "/c", "start", "", "excel"], "libreoffice": ["soffice", "--calc"]},
    "Darwin": {"notepad": ["open", "-a", "TextEdit"], "textedit": ["open", "-a", "TextEdit"],
               "calculator": ["open", "-a", "Calculator"], "excel": ["open", "-a", "Microsoft Excel"],
               "libreoffice": ["open", "-a", "LibreOffice"]},
}


def launch_app(name: str) -> str:
    key = name.strip().lower()
    command = APPS.get(SYSTEM, {}).get(key)
    if command is None:
        command = ["open", "-a", name] if SYSTEM == "Darwin" else [name]
    subprocess.Popen(command)
    time.sleep(2)
    return f"launched {name}"


def type_text(text: str) -> str:
    _gui().write(text, interval=0.01)
    return f"typed {len(text)} characters"


def press_keys(keys: list) -> str:
    keys = [str(k).lower() for k in keys]
    if SYSTEM == "Darwin":
        keys = ["command" if k in ("ctrl", "control", "cmd") else k for k in keys]
    _gui().hotkey(*keys)
    return "pressed " + "+".join(keys)


def wait(seconds: float) -> str:
    time.sleep(max(0.0, min(float(seconds), 10.0)))
    return "waited"


def screenshot(path: str) -> str:
    target = inside(path if path.endswith(".png") else path + ".png")
    if SYSTEM == "Darwin":
        subprocess.run(["screencapture", "-x", str(target)], check=True, timeout=30)
    else:
        from PIL import ImageGrab

        ImageGrab.grab().save(target)
    return f"saved screenshot {target.name} ({target.stat().st_size} bytes)"


def preview(path: str) -> str:
    """The saved screenshot as a small base64 JPEG, so the planner can see the screen it acts on."""
    import base64
    import io

    from PIL import Image

    with Image.open(inside(path if path.endswith(".png") else path + ".png")) as image:
        image = image.convert("RGB")
        image.thumbnail((1280, 1280))
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=60)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _gui():
    import pyautogui

    pyautogui.FAILSAFE = True
    return pyautogui


ACTIONS = {
    "create_spreadsheet": create_spreadsheet, "write_file": write_file, "read_file": read_file,
    "list_files": list_files, "open_path": open_path, "launch_app": launch_app, "type_text": type_text,
    "press_keys": press_keys, "wait": wait, "screenshot": screenshot,
}


def run(name: str, args: dict) -> tuple[bool, str]:
    action = ACTIONS.get(name)
    if action is None:
        return False, f"unknown action {name}"
    try:
        return True, action(**args)
    except Exception as error:  # health: allow BLE001 -- the failure is reported to the model, which can recover
        return False, f"{type(error).__name__}: {error}"[:500]

