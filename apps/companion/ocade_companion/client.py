"""HTTPS calls to the ocade-app Edge Function and the device token store."""

from __future__ import annotations

import http.client
import json
import os
import platform
import time
import urllib.error
import urllib.request
from pathlib import Path

from . import guard

API = "https://sazhgaisyhkdbrooycdv.supabase.co/functions/v1/ocade-app"
SITE = "https://ocade.in"
# Asked before a link from a web page may connect this computer; {} is its name.
CONNECT = {
    "en": ("Connect this computer?", "The OCADE account that made this link can then control {}. Continue only if you did this yourself just now."),
    "hi": ("यह कंप्यूटर जोड़ें?", "इसके बाद जिस OCADE खाते ने यह लिंक बनाया है, वह {} को नियंत्रित कर सकेगा। तभी आगे बढ़ें जब यह आपने अभी खुद किया हो।"),
}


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


def safe_name(text: str) -> str:
    """A task or skill id as a file name, whatever the server sent."""
    return "".join(c for c in str(text) if c.isalnum() or c in "-_")[:80] or "none"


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
    except (OSError, http.client.HTTPException, ValueError):  # no connection, one cut half way, or a hotel's sign-in page
        raise ApiError(0, "network") from None


class Device:
    """The connected device token, kept in the user's config folder."""

    def __init__(self, path: Path | None = None):
        self.path = path or config_dir() / "device.json"
        self.kind = "ios" if self.path.name == "iphone.json" else None  # an iPhone driven from this computer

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

    @staticmethod
    def describe(kind: str | None = None) -> dict:
        name = (platform.node() or "Computer") + (" iPhone" if kind == "ios" else "")
        return {"name": name, "platform": kind or platform.system()}

    def disconnect(self) -> None:
        """Signs this device out on the server too, so its token is useless even if someone copied it."""
        token = self.token
        self.forget()
        if token:
            try:
                call("disconnect", {}, token)
            except ApiError:
                pass  # offline: the device list on ocade.in still offers Remove

    def redeem(self, claim: str) -> None:
        """Browser first: the claim came from ocade.in through an ocade://connect link."""
        body = {"claim": claim, **self.describe(self.kind)}
        try:
            reply = call("link-redeem", body)
        except ApiError as error:
            if error.code != "confirm":
                raise
            from .tray import ask

            # The link may be a stranger's, and would let them control this computer.
            title, text = CONNECT.get(guard.computer_language(), CONNECT["en"])
            if ask("yes", title, text.format(body["name"])) != "True":
                raise
            reply = call("link-redeem", {**body, "confirm": True})
        self.save(reply["token"])

    def connect(self, open_page, wait=time.sleep, timeout: float = 600) -> bool:
        """Companion first: opens ocade.in, where the signed-in browser approves this computer. No code to type."""
        reply = call("link-start", self.describe(self.kind))
        open_page(f"{SITE}/app#/connect/{reply['claim']}")
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            wait(2)
            try:
                if call("link-status", {}, reply["token"]).get("paired"):
                    self.save(reply["token"])
                    return True
            except ApiError as error:
                if error.status == 410:
                    return False
        return False
