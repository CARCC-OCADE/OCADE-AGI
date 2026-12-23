"""Phone tools for an iPhone attached to this computer, through WebDriverAgent (Apple's XCUITest).

WebDriverAgent runs on the iPhone (or the iOS Simulator) and answers HTTP on port 8100; go-ios
(`ios`) starts it on a real iPhone and forwards the port. Elements come from the accessibility tree,
so taps hit real buttons, not guessed pixels.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import time
import urllib.error
import urllib.request

from . import stop

APPS = {
    "settings": "com.apple.Preferences", "safari": "com.apple.mobilesafari", "photos": "com.apple.mobileslideshow",
    "messages": "com.apple.MobileSMS", "mail": "com.apple.mobilemail", "notes": "com.apple.mobilenotes",
    "calendar": "com.apple.mobilecal", "maps": "com.apple.Maps", "camera": "com.apple.camera",
    "app store": "com.apple.AppStore", "clock": "com.apple.mobiletimer", "contacts": "com.apple.MobileAddressBook",
    "files": "com.apple.DocumentsApp", "reminders": "com.apple.reminders", "weather": "com.apple.weather",
    "calculator": "com.apple.calculator", "health": "com.apple.Health", "music": "com.apple.Music",
}
INTERESTING = {"XCUIElementTypeButton", "XCUIElementTypeCell", "XCUIElementTypeStaticText", "XCUIElementTypeTextField",
               "XCUIElementTypeSecureTextField", "XCUIElementTypeSwitch", "XCUIElementTypeLink", "XCUIElementTypeIcon",
               "XCUIElementTypeSearchField", "XCUIElementTypeTextView", "XCUIElementTypeTab", "XCUIElementTypeSlider"}


class WDA:
    def __init__(self, url: str):
        self.url = url.rstrip("/")
        self.session = ""
        self.elements: list[dict] = []
        self._helpers: list[subprocess.Popen] = []

    def _call(self, method: str, path: str, body: dict | None = None, timeout: float = 60) -> dict:
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(self.url + path, data=data, method=method, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read() or b"{}")

    def ready(self) -> bool:
        try:
            return bool(self._call("GET", "/status", timeout=5).get("value", {}).get("ready", True))
        except (OSError, ValueError):
            return False

    def start(self, wait: float = 90) -> None:
        """Connects to WebDriverAgent, starting it with go-ios on a USB/Wi-Fi iPhone when it is not running yet."""
        if not self.ready() and shutil.which("ios"):
            self._helpers = [subprocess.Popen(["ios", "forward", "8100", "8100"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL),
                             subprocess.Popen(["ios", "runwda"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
        deadline = time.monotonic() + wait
        while not self.ready():
            if time.monotonic() > deadline:
                raise RuntimeError(f"WebDriverAgent is not answering at {self.url}")
            time.sleep(2)
        self.session = self._call("POST", "/session", {"capabilities": {}})["sessionId"]

    def stop(self) -> None:
        for helper in self._helpers:
            helper.terminate()

    def _s(self, path: str) -> str:
        return f"/session/{self.session}{path}"

    def read_screen(self) -> str:
        tree = self._call("GET", "/source?format=json")["value"]
        self.elements = []
        lines = []

        def walk(node: dict) -> None:
            rect = node.get("rect") or {}
            label = node.get("label") or node.get("name") or node.get("value") or ""
            if node.get("type") in INTERESTING and node.get("isEnabled", True) and rect.get("width", 0) > 0 and (label or "Field" in node.get("type", "")):
                cx, cy = int(rect["x"] + rect["width"] / 2), int(rect["y"] + rect["height"] / 2)
                kind = node["type"].replace("XCUIElementType", "")
                secret = kind == "SecureTextField"
                if secret:
                    label = node.get("label") or node.get("name") or "password"
                self.elements.append({"x": cx, "y": cy, "label": str(label), "secret": secret, "box": (rect["x"], rect["y"], rect["x"] + rect["width"], rect["y"] + rect["height"])})
                lines.append(f"[{len(self.elements) - 1}] {kind} '{str(label)[:80]}' at ({cx},{cy})")
            for child in node.get("children") or []:
                walk(child)

        walk(tree)
        return "\n".join(lines[:200]) or "(nothing readable on screen)"

    def _pointer(self, steps: list[dict]) -> None:
        self._call("POST", self._s("/actions"), {"actions": [{"type": "pointer", "id": "finger", "parameters": {"pointerType": "touch"}, "actions": steps}]})

    def tap(self, index=None, x=None, y=None) -> str:
        if index is not None:
            point = self.elements[int(index)]
            x, y = point["x"], point["y"]
        if x is None or y is None:
            raise ValueError("give an element index, or x and y")
        self._pointer([{"type": "pointerMove", "duration": 0, "x": int(x), "y": int(y)}, {"type": "pointerDown"},
                       {"type": "pause", "duration": 80}, {"type": "pointerUp"}])
        return f"tapped ({int(x)},{int(y)})"

    def swipe(self, direction: str) -> str:
        size = self._call("GET", self._s("/window/size"))["value"]
        w, h = size["width"], size["height"]
        moves = {"up": (w / 2, h * .75, w / 2, h * .25), "down": (w / 2, h * .25, w / 2, h * .75),
                 "left": (w * .85, h / 2, w * .15, h / 2), "right": (w * .02, h / 2, w * .8, h / 2)}
        x1, y1, x2, y2 = moves[direction]
        self._pointer([{"type": "pointerMove", "duration": 0, "x": int(x1), "y": int(y1)}, {"type": "pointerDown"},
                       {"type": "pointerMove", "duration": 350, "x": int(x2), "y": int(y2)}, {"type": "pointerUp"}])
        return f"swiped {direction}"

    def type_text(self, text: str, index=None) -> str:
        if index is not None:
            self.tap(index=index)
            time.sleep(0.5)
        self._call("POST", self._s("/wda/keys"), {"value": list(text)})
        return f"typed {len(text)} characters"

    def press(self, key: str) -> str:
        if key == "home":
            self._call("POST", "/wda/homescreen")
        elif key == "enter":
            self._call("POST", self._s("/wda/keys"), {"value": ["\n"]})
        elif key == "back":
            self.swipe("right")  # iOS has no back button: an edge swipe goes back
        else:
            return "recents is not available on iPhone"
        return f"pressed {key}"

    def open_app(self, name: str) -> str:
        bundle = APPS.get(name.strip().lower(), name.strip() if "." in name else "")
        if not bundle:
            # Unknown app: search for it with Spotlight from the home screen.
            self.press("home")
            self.swipe("down")
            time.sleep(1)
            self.type_text(name + "\n")
            return f"searched for {name}"
        self._call("POST", self._s("/wda/apps/launch"), {"bundleId": bundle})
        return f"opened {name}"


    def facts(self, name: str, args: dict) -> dict:
        """What the iPhone itself calls the element an action would touch (see guard.Facts)."""
        item = None
        if args.get("index") is not None:
            item = self.elements[int(args["index"])] if 0 <= int(args["index"]) < len(self.elements) else None
        elif args.get("x") is not None and args.get("y") is not None:
            under = [e for e in self.elements if e["box"][0] <= args["x"] <= e["box"][2] and e["box"][1] <= args["y"] <= e["box"][3]]
            item = min(under, key=lambda e: (e["box"][2] - e["box"][0]) * (e["box"][3] - e["box"][1]), default=None)
        app = "" if name in ("open_app", "read_screen", "wait") else str((self._call("GET", "/wda/activeAppInfo").get("value") or {}).get("bundleId", ""))
        return {"app": app.lower(), **({"label": item["label"], "secret": item["secret"]} if item else {})}


def tools_for(wda: WDA):
    """Returns run(name, args) -> (ok, output) for the phone tool set the server plans with."""
    actions = {
        "read_screen": lambda a: wda.read_screen(),
        "tap": lambda a: wda.tap(a.get("index"), a.get("x"), a.get("y")),
        "type_text": lambda a: wda.type_text(str(a["text"]), a.get("index")),
        "swipe": lambda a: wda.swipe(str(a["direction"])),
        "press": lambda a: wda.press(str(a["key"])),
        "open_app": lambda a: wda.open_app(str(a["name"])),
        "wait": lambda a: (stop.sleep(min(float(a.get("seconds", 1)), 10)), "waited")[1],
    }

    def run(name: str, args: dict) -> tuple[bool, str]:
        if name not in actions:
            return False, f"unknown tool {name}"
        try:
            return True, str(actions[name](args))[:6000]
        except (OSError, ValueError, KeyError, IndexError, RuntimeError, urllib.error.URLError) as error:
            return False, f"{type(error).__name__}: {error}"[:500]

    run.facts = wda.facts
    return run
