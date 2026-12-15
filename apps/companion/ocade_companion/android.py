"""Drives an Android phone plugged into (or on Wi-Fi debugging with) this computer, through adb.

Nothing is installed on the phone: USB debugging is enough. The screen is read from uiautomator's
accessibility dump, so the planner taps elements by index, like on iPhone. Used with
`ocade-companion --android [SERIAL]`, which pairs the phone as its own device."""

from __future__ import annotations

import re
import shutil
import subprocess
import time
import xml.etree.ElementTree as ET

BOUNDS = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")
KEYS = {"back": "KEYCODE_BACK", "home": "KEYCODE_HOME", "recents": "KEYCODE_APP_SWITCH", "enter": "KEYCODE_ENTER"}


class ADB:
    def __init__(self, serial: str = "", adb: str | None = None, run=subprocess.run):
        self.adb = adb or shutil.which("adb") or "adb"
        self.serial = serial
        self._run = run
        self.items: list[tuple[int, int, str]] = []

    def shell(self, *args: str, timeout: float = 30) -> str:
        command = [self.adb, *(["-s", self.serial] if self.serial else []), "shell", *args]
        done = self._run(command, capture_output=True, text=True, timeout=timeout)
        if done.returncode != 0:
            raise RuntimeError((done.stderr or done.stdout or "adb failed").strip()[:300])
        return done.stdout

    def start(self) -> None:
        if "1" not in self.shell("echo", "1", timeout=10):
            raise RuntimeError("no Android phone answered: plug it in and allow USB debugging")

    def size(self) -> tuple[int, int]:
        match = re.search(r"(\d+)x(\d+)", self.shell("wm", "size"))
        return (int(match[1]), int(match[2])) if match else (1080, 2400)

    def read_screen(self) -> str:
        xml = self.shell("uiautomator", "dump", "/dev/tty", timeout=20)
        xml = xml[xml.find("<?xml"):xml.rfind(">") + 1] if "<?xml" in xml else xml
        root = ET.fromstring(xml)
        self.items, lines = [], []
        for node in root.iter("node"):
            label = node.get("text") or node.get("content-desc") or ""
            useful = node.get("clickable") == "true" or node.get("focusable") == "true" or label
            match = BOUNDS.match(node.get("bounds", ""))
            if not useful or not match or not label and node.get("class", "").endswith("Layout"):
                continue
            x1, y1, x2, y2 = map(int, match.groups())
            if x2 <= x1 or y2 <= y1:
                continue
            kind = node.get("class", "").rsplit(".", 1)[-1]
            self.items.append(((x1 + x2) // 2, (y1 + y2) // 2, kind))
            focus = " (focused)" if node.get("focused") == "true" else ""
            lines.append(f"[{len(self.items) - 1}] {kind} {label[:80]!r}{focus} @({(x1 + x2) // 2},{(y1 + y2) // 2})")
        return "\n".join(lines[:200]) or "(nothing readable on screen)"

    def _point(self, index, x, y) -> tuple[int, int]:
        if index is not None:
            try:
                x, y, _ = self.items[int(index)]
            except IndexError:
                raise IndexError(f"no element {index}; call read_screen again") from None
        if x is None or y is None:
            raise ValueError("give an element index from read_screen, or x and y")
        return int(x), int(y)

    def tap(self, index=None, x=None, y=None) -> str:
        x, y = self._point(index, x, y)
        self.shell("input", "tap", str(x), str(y))
        return f"tapped ({x},{y})"

    def swipe(self, direction: str) -> str:
        w, h = self.size()
        cx, cy = w // 2, h // 2
        dx, dy = {"up": (0, -h // 3), "down": (0, h // 3), "left": (-w // 3, 0), "right": (w // 3, 0)}[direction]
        # Swiping "up" scrolls the content down, as on a touch screen.
        self.shell("input", "swipe", str(cx - dx), str(cy - dy), str(cx + dx), str(cy + dy), "250")
        return f"swiped {direction}"

    def type_text(self, text: str, index=None) -> str:
        if index is not None:
            self.tap(index)
            time.sleep(0.2)
        # `input text` needs spaces as %s and shell metacharacters escaped.
        escaped = re.sub(r"([\\\"'`$&|;<>()*?~#!])", r"\\\1", text).replace(" ", "%s")
        self.shell("input", "text", escaped)
        return f"typed {len(text)} characters"

    def press(self, key: str) -> str:
        self.shell("input", "keyevent", KEYS[key])
        return f"pressed {key}"

    def open_app(self, name: str) -> str:
        wanted = name.strip().lower()
        packages = [line.removeprefix("package:").strip() for line in self.shell("pm", "list", "packages").splitlines()]
        matches = [p for p in packages if wanted.replace(" ", "") in p.lower()]
        if not matches:
            raise LookupError(f"no installed app matches {name!r}")
        package = min(matches, key=len)
        self.shell("monkey", "-p", package, "-c", "android.intent.category.LAUNCHER", "1")
        time.sleep(0.6)
        return f"opened {package}"


def tools_for(adb: ADB):
    """run(name, args) -> (ok, output) for the phone tool set the server plans with."""
    actions = {
        "read_screen": lambda a: adb.read_screen(),
        "tap": lambda a: adb.tap(a.get("index"), a.get("x"), a.get("y")),
        "type_text": lambda a: adb.type_text(str(a["text"]), a.get("index")),
        "swipe": lambda a: adb.swipe(str(a["direction"])),
        "press": lambda a: adb.press(str(a["key"])),
        "open_app": lambda a: adb.open_app(str(a["name"])),
        "wait": lambda a: (time.sleep(min(float(a.get("seconds", 1)), 10)), "waited")[1],
    }

    def run(name: str, args: dict) -> tuple[bool, str]:
        if name not in actions:
            return False, f"unknown tool {name}"
        try:
            return True, str(actions[name](args))[:6000]
        except (OSError, ValueError, KeyError, IndexError, LookupError, RuntimeError, ET.ParseError,
                subprocess.TimeoutExpired) as error:
            return False, f"{type(error).__name__}: {error}"[:500]

    return run
