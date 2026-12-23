"""The Companion's own updates. An update is installed only when its list is signed with OCADE's release key and the
download matches the signed SHA-256. The old version supervises the new one: if it does not report that it works,
the old version is put back and started again.

RELEASE_KEY is the public half of the owner's Ed25519 key (apps/companion/release.py makes the pair). While it is
empty no update is ever installed: an unsigned update is never trusted."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

from . import __version__, client

RELEASE_KEY = ""
BASE = "https://github.com/CARCC-OCADE/OCADE-AGI/releases/download/companion-latest/"
FILES = {"Windows": "OCADE-Companion-Windows.exe", "Darwin": "OCADE-Companion-macOS.zip"}
HEALTHY_WITHIN = 60.0
CHECK_EVERY = 6 * 3600


class Refused(Exception):
    """The update is not genuine or not newer. Nothing was changed."""


def _fetch(name: str) -> bytes:
    with urllib.request.urlopen(BASE + name, timeout=120) as response:
        return response.read()


def version(text: str) -> tuple[int, ...]:
    return tuple(int(p) for p in text.split("."))


def genuine(manifest: bytes, signature: bytes, key: str | None = None) -> dict:
    """The signed release list, or Refused."""
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    key = RELEASE_KEY if key is None else key
    if not key:
        raise Refused("updates are off: this build has no release key")
    try:
        Ed25519PublicKey.from_public_bytes(base64.b64decode(key)).verify(base64.b64decode(signature), manifest)
        data = json.loads(manifest)
        version(data["version"])
        return data
    except (InvalidSignature, ValueError, KeyError) as error:
        raise Refused("the update is not signed by OCADE") from error


def available(fetch=_fetch, current: str = __version__, key: str | None = None) -> dict | None:
    """The signed newer release, or None when this is the newest. An older one is refused, never installed."""
    data = genuine(fetch("companion.json"), fetch("companion.json.sig"), key)
    return data if version(data["version"]) > version(current) else None


def download(release: dict, folder: Path, fetch=_fetch, system: str | None = None) -> Path:
    name = FILES[system or platform.system()]
    body = fetch(name)
    if hashlib.sha256(body).hexdigest() != release["files"][name]:
        raise Refused("the download does not match its signed fingerprint")
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / name
    target.write_bytes(body)
    return target


def installed() -> Path | None:
    """What an update replaces: the .exe on Windows, the .app on a Mac. None when run from source or pip."""
    if not getattr(sys, "frozen", False):
        return None
    exe = Path(sys.executable)
    return next((p for p in exe.parents if p.suffix == ".app"), None) if platform.system() == "Darwin" else exe


def _unpack(archive: Path, folder: Path) -> Path:
    if archive.suffix != ".zip":
        return archive
    # ditto keeps the links and permissions inside an .app that Python's zipfile drops.
    if shutil.which("ditto"):
        subprocess.run(["ditto", "-x", "-k", str(archive), str(folder)], check=True, timeout=120)
    else:
        with zipfile.ZipFile(archive) as z:
            z.extractall(folder)
    return next(folder.glob("*.app"))


def _program(target: Path) -> list[str]:
    if target.suffix == ".app":
        return [str(next((target / "Contents" / "MacOS").iterdir()))]
    return [str(target)]


def healthy_mark() -> Path:
    return client.config_dir() / "updated-ok"


def swap(new: Path, target: Path, start=None, wait: float = HEALTHY_WITHIN) -> bool:
    """Puts `new` in place of `target` and starts it. True when it reported that it works; otherwise the old version is
    back in place."""
    old = target.with_name(target.name + ".old")
    if old.is_dir():
        shutil.rmtree(old)
    else:
        old.unlink(missing_ok=True)
    mark = healthy_mark()
    mark.unlink(missing_ok=True)
    os.replace(target, old)
    process = None
    try:
        shutil.move(str(new), str(target))
        if target.is_file():
            target.chmod(0o755)
        process = (start or (lambda p: subprocess.Popen([*_program(p), "--updated"])))(target)
        deadline = time.monotonic() + wait
        while time.monotonic() < deadline and process.poll() is None:
            if mark.exists():
                return True
            time.sleep(0.1)
        if mark.exists():
            return True
    except OSError:
        pass  # the new file could not start at all: put the old one back below
    if process and process.poll() is None:
        process.kill()
        process.wait(10)
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink(missing_ok=True)
    os.replace(old, target)
    return False


def confirm() -> None:
    """The new version says it works: it started, and reached its tray."""
    healthy_mark().write_text(__version__, encoding="utf-8")


def _failed() -> Path:
    return client.config_dir() / "update-failed"


def update(release_lock=lambda: None, fetch=_fetch) -> str:
    """Checks, downloads and installs. Returns "" when there is nothing to do, "updated" when this old process should
    now end, or why not."""
    target = installed()
    if target is None:
        return ""
    release = available(fetch)
    if release is None or (_failed().exists() and _failed().read_text() == release["version"]):
        return ""
    folder = client.config_dir() / "update"
    shutil.rmtree(folder, ignore_errors=True)
    new = _unpack(download(release, folder, fetch), folder)
    release_lock()
    if swap(new, target):
        return "updated"
    _failed().write_text(release["version"])  # not tried again until a newer one is out
    return f"Version {release['version']} did not start, so the old version was put back."
