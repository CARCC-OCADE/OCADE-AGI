"""The actions a task may take. Files stay inside the OCADE workspace folder."""

from __future__ import annotations

import json
import os
import platform
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import presence, screen, stop

SYSTEM = platform.system()


_agent = threading.local()
_chosen: list[Path] = []


def use_workspace(path: str) -> None:
    """Set by `--workspace`; tasks read and write only inside this folder."""
    _chosen[:] = [Path(path)]


def workspace() -> Path:
    """The OCADE folder, or this agent's own copy of it while two methods race (race.py)."""
    path = getattr(_agent, "workspace", None) or (_chosen[0] if _chosen else Path.home() / "OCADE Workspace")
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
    return "\n".join(n for n in names[:200] if not n.startswith("receipts/")) or "(empty)"


def open_path(path: str) -> str:
    target = inside(path)
    if not target.exists():
        raise FileNotFoundError(path)
    if SYSTEM == "Windows":
        os.startfile(target)
    else:
        subprocess.Popen(["open" if SYSTEM == "Darwin" else "xdg-open", str(target)])
    return f"opened {target.name}"


def launch_app(name: str) -> str:
    """Starts an app by the name a person would use, through the system's own lookup (no fixed list)."""
    before = screen.focus()
    if SYSTEM == "Windows":
        try:
            os.startfile(name)  # App Paths and PATH: explorer, chrome, excel, notepad, ...
        except OSError:
            _gui().press("win")  # Start menu search finds installed and Store apps by display name
            stop.sleep(0.35)
            _gui().write(name)
            stop.sleep(0.5)
            _gui().press("enter")
    elif SYSTEM == "Darwin":
        subprocess.run(["open", "-a", name], check=True, timeout=15, capture_output=True)
    else:
        found = shutil.which(name) or shutil.which(name.lower().replace(" ", "-"))
        subprocess.Popen([found] if found else ["gtk-launch", name])
    _settle(before)
    return f"launched {name}" + _where()


def open_folder(path: str) -> str:
    """Opens a folder in the file manager: an absolute path, ~/..., or a folder in the home folder such as Downloads."""
    raw = os.path.expandvars(os.path.expanduser(path.strip()))
    target = Path(raw)
    if not target.is_absolute():
        target = Path.home() / raw
    if not target.is_dir():
        raise FileNotFoundError(f"no folder {target}")
    before = screen.focus()
    if SYSTEM == "Windows":
        os.startfile(target)
    else:
        subprocess.Popen(["open" if SYSTEM == "Darwin" else "xdg-open", str(target)])
    _settle(before)
    return f"opened folder {target}" + _where()


def _settle(before: str, limit: float = 4.0) -> None:
    """Waits until the foreground changes (a window opened) instead of a fixed sleep."""
    if not screen.available():
        stop.sleep(1.2)
        return
    deadline = time.monotonic() + limit
    while time.monotonic() < deadline and screen.focus() == before:
        stop.sleep(0.1)
    stop.sleep(0.15)


def _where() -> str:
    where = screen.focus()
    return f" [{where}]" if where else ""


def read_screen(window: str = "") -> str:
    _agent.looked = True
    return screen.read(window)


def click(index: int | None = None, x: int | None = None, y: int | None = None, button: str = "left", double: bool = False) -> str:
    if index is not None:
        x, y = screen.point(int(index))
    if x is None or y is None:
        raise ValueError("give an element index from read_screen, or x and y")
    aim(int(x), int(y))
    _gui().click(int(x), int(y), clicks=2 if double else 1, button=button if button in ("left", "right", "middle") else "left")
    stop.sleep(0.12)
    return f"clicked ({x},{y})" + _where()


def scroll(direction: str = "down", amount: int = 5) -> str:
    clicks = max(1, min(int(amount), 30)) * 120
    _gui().scroll(clicks if direction == "up" else -clicks)
    return f"scrolled {direction}"


def focus_window(title: str) -> str:
    """Brings the first window whose title contains this text to the front."""
    window = screen.find_window(title) if SYSTEM == "Windows" else 0
    if not window:
        raise LookupError(f"no window titled like {title!r}")
    presence.acted()
    if not screen.bring_front(window):
        raise RuntimeError("Windows kept another window in front. Work in the background with invoke and a window instead.")
    return f"focused {title!r}" + _where()


def type_text(text: str) -> str:
    if text.isascii():
        _gui().write(text, interval=0)
    else:  # the keyboard driver only types ASCII; paste anything else
        import pyperclip

        pyperclip.copy(text)
        press_keys(["ctrl", "v"])
    return f"typed {len(text)} characters" + _where()


def press_keys(keys: list) -> str:
    keys = [str(k).lower() for k in keys]
    if SYSTEM == "Darwin":
        keys = ["command" if k in ("ctrl", "control", "cmd") else k for k in keys]
    _gui().hotkey(*keys)
    stop.sleep(0.08)
    return "pressed " + "+".join(keys) + _where()


def wait(seconds: float) -> str:
    stop.sleep(max(0.0, min(float(seconds), 10.0)))
    return "waited"


def screenshot(path: str) -> str:
    """The last resort: only after read_screen could not see the app."""
    if screen.available() and not getattr(_agent, "looked", False):
        raise RuntimeError("use read_screen first; a screenshot is only for an app it cannot see")
    target = inside(path if path.endswith(".png") else path + ".png")
    if SYSTEM == "Darwin":
        subprocess.run(["screencapture", "-x", str(target)], check=True, timeout=30)
    else:
        from PIL import ImageGrab

        # Every monitor, with password fields blacked out before the picture is saved or sent.
        picture = ImageGrab.grab(all_screens=True) if SYSTEM == "Windows" else ImageGrab.grab()
        _black_out(picture)
        picture.save(target)
    return f"saved screenshot {target.name} ({target.stat().st_size} bytes)"


def _black_out(picture) -> None:
    from PIL import ImageDraw

    boxes = screen.secret_boxes()
    if boxes:
        left, top = _origin()
        draw = ImageDraw.Draw(picture)
        for x1, y1, x2, y2 in boxes:
            draw.rectangle((x1 - left, y1 - top, x2 - left, y2 - top), fill="black")


def _origin() -> tuple[int, int]:
    """The top-left corner of all monitors together: negative when one sits left of or above the main one."""
    import ctypes

    metrics = ctypes.windll.user32.GetSystemMetrics
    return metrics(76), metrics(77)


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
    # pyautogui's helper for finding mouse positions ends the whole program where Tk is missing. OCADE never uses it.
    sys.modules.setdefault("mouseinfo", None)  # type: ignore[arg-type]
    import pyautogui

    presence.acted()
    pyautogui.FAILSAFE = True
    pyautogui.PAUSE = 0.02  # the default 0.1 s after every call makes a task feel sluggish
    return pyautogui


def invoke(name: str, action: str = "click", value: str = "", kind: str = "", window: str = "") -> str:
    return screen.invoke(name, action, value, kind, window) + _where()


def video_edit(**args) -> str:
    from .video import video_edit as edit

    return edit(**args)


def office(**args) -> str:
    from .office import office as run_office

    return run_office(**args)


def render(**args) -> str:
    from .render import render as run_render

    return run_render(**args)


def browser(**args) -> str:
    from .browser import browser as run_browser

    return run_browser(**args)


def run_command(**args) -> str:
    from .command import run_command as run_shell

    return run_shell(**args)


def mcp(**args) -> str:
    from .command import mcp as run_mcp

    return run_mcp(**args)


def ask_pc(question: str) -> str:
    from .index import answer

    return answer(question)


ACTIONS = {
    "ask_pc": ask_pc,
    "run_command": run_command, "mcp": mcp,
    "invoke": invoke, "video_edit": video_edit, "office": office, "browser": browser, "render": render,
    "create_spreadsheet": create_spreadsheet, "write_file": write_file, "read_file": read_file,
    "list_files": list_files, "open_path": open_path, "launch_app": launch_app, "type_text": type_text,
    "press_keys": press_keys, "wait": wait, "screenshot": screenshot, "open_folder": open_folder,
    "read_screen": read_screen, "click": click, "scroll": scroll, "focus_window": focus_window,
}


# Actions that use the one mouse and keyboard. Team agents take turns on them, and every agent waits
# while the person types in the floating bubble, so OCADE never types into what they are writing.
SCREEN = {"launch_app", "open_folder", "click", "scroll", "focus_window", "type_text", "press_keys", "open_path"}
# The person's own mouse and keyboard. Swarm agents never use them unless settings.json allows it
# ("swarm_real_mouse": true): they work through invoke, office, browser and file tools in the background.
REAL_INPUT = {"click", "scroll", "type_text", "press_keys"}
# Tasks sent with "Work only in the background": nothing that takes the front window either.
QUIET: set[str] = set()
INPUT = threading.RLock()
TYPING_PAUSE = 1.2


def set_agent(role: str, colour: str, background: bool = False) -> None:
    _agent.role, _agent.colour, _agent.background, _agent.looked = role, colour, background, False


def use_copy(path: Path | None) -> None:
    """Points this thread's file tools at a separate copy of the workspace (None: back to the shared one)."""
    _agent.workspace = path


def on_copy() -> bool:
    return getattr(_agent, "workspace", None) is not None


def facts(name: str, args: dict) -> dict:
    """What this computer knows about the control or page an action would touch (see guard.Facts)."""
    if name == "browser":
        from . import browser as pages

        return pages.facts(str(args.get("action", "")), str(args.get("target", "")))
    if name == "invoke":
        return screen.facts(str(args.get("name", "")), str(args.get("kind", "")), str(args.get("window", "")))
    if name == "click":
        return screen.facts("", index=None if args.get("index") is None else int(args["index"]), x=args.get("x"), y=args.get("y"))
    if name == "read_screen":  # so an app the person denied is not read either
        return {"window": str(args.get("window") or "") or screen.where()[0]}
    return screen.facts("") if name in ("type_text", "press_keys", "scroll") else {}


def busy(name: str, args: dict, seen: dict) -> bool:
    """True when the person is still working in the window this action needs, after a short wait."""
    if name not in REAL_INPUT and name not in ("invoke", "focus_window"):
        return False
    return not presence.wait_free(str(seen.get("window") or args.get("window") or args.get("title") or ""), lambda: screen.where()[0])


def agent_role() -> str:
    return getattr(_agent, "role", "")


def real_mouse_allowed() -> bool:
    from .client import config_dir

    try:
        return json.loads((config_dir() / "settings.json").read_text()).get("swarm_real_mouse") is True
    except (OSError, ValueError, AttributeError):
        return False


def aim(x: int, y: int, window: int = 0) -> None:
    """Where this agent is acting on screen, inside which app window. Its coloured cursor glides there and is
    drawn only while that window is the one on top at that spot, never over another app."""
    _agent.point, _agent.window = (x, y), window


def _point() -> tuple[int, int, int] | None:
    point = screen.target()
    if point is not None:
        return (*point, screen.target_window())
    point, window = getattr(_agent, "point", None), getattr(_agent, "window", 0)
    _agent.point, _agent.window = None, 0
    return (*point, window) if point else None


def _wait_for_person() -> None:
    from .client import config_dir

    mark = config_dir() / "typing"
    while True:
        try:
            idle = time.time() - mark.stat().st_mtime
        except OSError:
            return
        if idle >= TYPING_PAUSE:
            return
        time.sleep(TYPING_PAUSE - idle)


_marks: dict[str, dict] = {}
_marks_lock = threading.Lock()


def _show_cursor(name: str, args: dict | None = None) -> None:
    """Tells the bubble what each agent is doing, so it draws one coloured cursor per agent, gliding to the spot
    the agent acted on inside the app's own window. Agents working in hidden apps or files show no cursor."""
    role = getattr(_agent, "role", "")
    point = _point()
    if not role:
        return
    from .client import config_dir

    from .cursors import doing

    mark = {"colour": _agent.colour, "action": name, "detail": doing(name, args or {}), "at": time.time()}
    if point and point[2]:  # a spot inside a known app window; otherwise no cursor is drawn
        mark["x"], mark["y"], mark["window"] = point
    with _marks_lock:
        _marks[role] = mark
        fresh = {r: m for r, m in _marks.items() if time.time() - m["at"] < 30}
        _marks.clear()
        _marks.update(fresh)
        try:
            (config_dir() / "swarm.json").write_text(json.dumps(fresh))
        except OSError:
            pass


def _popups(name: str) -> str:
    """After anything that can open or change a window, clear nuisance pop-ups and describe the rest."""
    if name not in SCREEN and name != "invoke":
        return ""
    try:
        return screen.clear_popups()
    except Exception as error:  # health: allow BLE001 -- the action itself succeeded; say why the check could not run
        return f" [pop-up check failed: {type(error).__name__}]"


def run(name: str, args: dict) -> tuple[bool, str]:
    action = ACTIONS.get(name)
    if action is None:
        return False, f"unknown action {name}"
    if name in SCREEN and stop.current() in QUIET:
        return False, (f"{name} was not run: the person chose to work only in the background. "
                       "Use invoke with a window, office, browser, files or run_command, or leave this step out and say so.")
    if name in REAL_INPUT and getattr(_agent, "background", False) and not real_mouse_allowed():
        return False, (f"{name} would take the person's own mouse or keyboard, which Swarm agents never use. "
                       "Use invoke (press, fill, toggle by name), browser, office or a file tool instead.")
    try:
        if name in SCREEN:
            with INPUT:
                _wait_for_person()
                result = action(**args) + _popups(name)
                _show_cursor(name, args)
                return True, result
        result = action(**args) + _popups(name)
        _show_cursor(name, args)
        return True, result
    except stop.Stopped:
        raise
    except Exception as error:  # health: allow BLE001 -- the failure is reported to the model, which can recover
        return False, f"{type(error).__name__}: {error}"[:500]
