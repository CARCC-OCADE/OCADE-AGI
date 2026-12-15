"""HTTPS calls to the ocade-app Edge Function and the device token store."""

from __future__ import annotations

import json
import os
import platform
import urllib.error
import urllib.request
from pathlib import Path

API = "https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-app"


class ApiError(Exception):
    def __init__(self, status: int, code: str):
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code


def config_dir() -> Path:
    if platform.system() == "Windows":
        base = Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming")
    elif platform.system() == "Darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    path = base / "OCADE Companion"
    path.mkdir(parents=True, exist_ok=True)
    return path


def call(route: str, body: dict, token: str = "") -> dict:
    request = urllib.request.Request(
        f"{API}/{route}",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            return json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as error:
        try:
            code = json.loads(error.read() or b"{}").get("error", "error")
        except ValueError:
            code = "error"
        raise ApiError(error.code, code) from None
    except (urllib.error.URLError, TimeoutError):
        raise ApiError(0, "network") from None


class Device:
    """The paired device token, kept in the user's config folder."""

    def __init__(self, path: Path | None = None):
        self.path = path or config_dir() / "device.json"

    @property
    def token(self) -> str:
        try:
            return json.loads(self.path.read_text())["token"]
        except (OSError, ValueError, KeyError):
            return ""

    def save(self, token: str) -> None:
        self.path.write_text(json.dumps({"token": token}))
        if platform.system() != "Windows":
            self.path.chmod(0o600)

    def forget(self) -> None:
        self.path.unlink(missing_ok=True)

    def pair(self, code: str, kind: str | None = None) -> None:
        name = (platform.node() or "Computer") + (" iPhone" if kind == "ios" else "")
        reply = call("pair", {"code": code, "name": name, "platform": kind or platform.system()})
        self.save(reply["token"])
