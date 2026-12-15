"""Registers the Companion with the operating system for the current user only (no admin rights):
the ocade:// link that ocade.in opens to connect, and starting with the computer so it waits in the tray.
macOS takes the ocade:// scheme from the app bundle's Info.plist instead (see installer)."""

from __future__ import annotations

import platform
import shlex
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

SYSTEM = platform.system()
SCHEME = "ocade"


def launcher() -> list[str]:
    """The command that starts this Companion: the frozen app itself, or this Python with the module."""
    if getattr(sys, "frozen", False):
        return [sys.executable]
    return [sys.executable, "-m", "ocade_companion"]


def claim_from(argument: str) -> str | None:
    """`ocade://connect?c=CLAIM` (what the browser passes) or a bare claim."""
    if argument.startswith(SCHEME + "://"):
        url = urlparse(argument)
        if url.netloc != "connect":
            return None
        return (parse_qs(url.query).get("c") or [None])[0]
    return argument or None


def _windows_command(args: list[str]) -> str:
    return " ".join(f'"{a}"' for a in args)


def register_link() -> None:
    command = launcher()
    if SYSTEM == "Windows":
        import winreg

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"Software\Classes\{SCHEME}") as key:
            winreg.SetValueEx(key, "", 0, winreg.REG_SZ, "URL:OCADE Companion")
            winreg.SetValueEx(key, "URL Protocol", 0, winreg.REG_SZ, "")
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"Software\Classes\{SCHEME}\shell\open\command") as key:
            winreg.SetValueEx(key, "", 0, winreg.REG_SZ, _windows_command(command) + ' connect "%1"')
    elif SYSTEM == "Linux":
        apps = Path.home() / ".local" / "share" / "applications"
        apps.mkdir(parents=True, exist_ok=True)
        (apps / "ocade-companion-link.desktop").write_text(
            "[Desktop Entry]\nType=Application\nName=OCADE Companion\nNoDisplay=true\n"
            f"Exec={shlex.join(command)} connect %u\nMimeType=x-scheme-handler/{SCHEME};\n", encoding="utf-8")
        mime = Path.home() / ".config" / "mimeapps.list"
        text = mime.read_text(encoding="utf-8") if mime.exists() else ""
        line = f"x-scheme-handler/{SCHEME}=ocade-companion-link.desktop"
        if line not in text:
            if "[Default Applications]" not in text:
                text += "\n[Default Applications]\n"
            text = text.replace("[Default Applications]\n", f"[Default Applications]\n{line}\n", 1)
            mime.parent.mkdir(parents=True, exist_ok=True)
            mime.write_text(text, encoding="utf-8")


def set_autostart(on: bool) -> None:
    command = launcher()
    if SYSTEM == "Windows":
        import winreg

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
            if on:
                winreg.SetValueEx(key, "OCADE Companion", 0, winreg.REG_SZ, _windows_command(command))
            else:
                try:
                    winreg.DeleteValue(key, "OCADE Companion")
                except FileNotFoundError:
                    pass
        return
    if SYSTEM == "Darwin":
        path = Path.home() / "Library" / "LaunchAgents" / "in.ocade.companion.plist"
        body = "".join(f"<string>{a}</string>" for a in command)
        content = ('<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>'
                   "<key>Label</key><string>in.ocade.companion</string>"
                   f"<key>ProgramArguments</key><array>{body}</array><key>RunAtLoad</key><true/></dict></plist>\n")
    else:
        path = Path.home() / ".config" / "autostart" / "ocade-companion.desktop"
        content = f"[Desktop Entry]\nType=Application\nName=OCADE Companion\nExec={shlex.join(command)}\nX-GNOME-Autostart-enabled=true\n"
    if on:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    else:
        path.unlink(missing_ok=True)
