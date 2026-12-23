"""What this computer currently lets OCADE do, for the Permissions page. Nothing is changed or asked for here."""

from __future__ import annotations

import platform
import subprocess

from . import automations, index, skills, stop
from . import __version__

# Opened from the Permissions page's button: the system's own settings page for each permission.
SETTINGS = {
    "Windows": {"screen": "ms-settings:privacy-graphicscaptureprogrammatic", "accessibility": "ms-settings:easeofaccess", "notifications": "ms-settings:notifications",
                "microphone": "ms-settings:privacy-microphone", "camera": "ms-settings:privacy-webcam", "location": "ms-settings:privacy-location",
                "files": "ms-settings:privacy-broadfilesystemaccess", "startup": "ms-settings:startupapps", "usb": "ms-settings:usb"},
    "Darwin": {name: "x-apple.systempreferences:com.apple.preference.security?Privacy_" + pane for name, pane in
               {"screen": "ScreenCapture", "accessibility": "Accessibility", "microphone": "Microphone", "camera": "Camera", "location": "LocationServices", "files": "AllFiles"}.items()}
    | {"startup": "x-apple.systempreferences:com.apple.LoginItems-Settings.extension", "notifications": "x-apple.systempreferences:com.apple.Notifications-Settings.extension"},
}


def _mac(framework: str, function: str) -> str:
    import ctypes
    import ctypes.util

    check = getattr(ctypes.cdll.LoadLibrary(ctypes.util.find_library(framework)), function)
    check.restype = ctypes.c_bool
    return "allowed" if check() else "denied"


def states(startup: bool) -> dict[str, str]:
    """allowed, denied, or not needed for each permission this computer has a say in."""
    name = platform.system()
    if name == "Darwin":
        control = {"screen": _mac("CoreGraphics", "CGPreflightScreenCaptureAccess"), "accessibility": _mac("ApplicationServices", "AXIsProcessTrusted")}
    else:
        control = {"screen": "allowed", "accessibility": "allowed" if name == "Windows" else "not needed"}
    return {**control, "files": "allowed", "usb": "not needed", "startup": "allowed" if startup else "denied"}


def open_settings(name: str) -> str:
    target = SETTINGS.get(platform.system(), {}).get(name)
    if not target:
        raise ValueError("Open your system settings to change this. This computer has no direct page for it.")
    if platform.system() == "Windows":
        import os

        os.startfile(target)
    else:
        subprocess.Popen(["open", target])
    return "Opened the settings page on the computer."


def report(startup: bool) -> dict:
    """What ocade.in shows about this device."""
    return {"version": __version__, "permissions": {**states(startup), "stop_key": stop.HOTKEY},
            "skills": [{"id": s["id"], "name": s["name"], "steps": len(s["steps"]), "params": [{"name": p["name"], "label": p.get("label", p["name"]), "default": ""} for p in s["params"]]} for s in skills.all_skills()[:100]],
            "automations": [{"id": a["id"], "skill": a["skill"], "name": a["name"], "when": automations.words(a["when"]), "on": a["on"]} for a in automations.load()],
            "index": index.stats()}
