"""When this, do that: runs a saved skill on a schedule, when a new file appears, an email arrives or a device is
plugged in. Every one is off until the person switches it on, and all of them are listed on ocade.in."""

from __future__ import annotations

import json
import platform
import re
import threading
import time
import uuid
from pathlib import Path

from . import client

DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
KINDS = ("time", "file", "email", "device")
SETTLED = 2.0  # a new file must stop growing for this long before a skill touches it
_lock = threading.Lock()


def _path() -> Path:
    return client.config_dir() / "automations.json"


def load() -> list[dict]:
    try:
        data = json.loads(_path().read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _save(items: list[dict]) -> None:
    temporary = _path().with_suffix(".tmp")
    temporary.write_text(json.dumps(items), encoding="utf-8")
    temporary.replace(_path())


def check(when: dict) -> dict:
    """The trigger, cleaned. Raises ValueError with a sentence the person can act on."""
    kind = when.get("kind")
    if kind == "time":
        if when.get("every"):
            minutes = int(when["every"])
            if not 5 <= minutes <= 1440:
                raise ValueError("Choose between 5 minutes and 24 hours.")
            return {"kind": kind, "every": minutes}
        if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(when.get("at", ""))):
            raise ValueError("Choose a time such as 09:00.")
        days = [d for d in when.get("days") or DAYS if d in DAYS]
        return {"kind": kind, "at": when["at"], "days": days or list(DAYS)}
    if kind == "file":
        folder = Path(str(when.get("folder", ""))).expanduser()
        if not folder.is_dir():
            raise ValueError("That folder does not exist on this computer.")
        return {"kind": kind, "folder": str(folder), "pattern": str(when.get("pattern") or "*")[:80]}
    if kind == "email":
        if platform.system() != "Windows":
            raise ValueError("Email triggers need Outlook for Windows on this computer.")
        return {"kind": kind, "from": str(when.get("from", ""))[:120], "subject": str(when.get("subject", ""))[:120]}
    if kind == "device":
        return {"kind": kind, "name": str(when.get("name", ""))[:80]}
    raise ValueError("Choose a time, a new file, an email or a device.")


def words(when: dict) -> str:
    if when["kind"] == "time":
        return f"Every {when['every']} minutes" if when.get("every") else f"At {when['at']}, " + ("every day" if len(when["days"]) == 7 else ", ".join(d.capitalize() for d in when["days"]))
    if when["kind"] == "file":
        return f"New file {when['pattern']} in {when['folder']}"
    if when["kind"] == "email":
        return "Email" + (f" from {when['from']}" if when["from"] else "") + (f" about {when['subject']}" if when["subject"] else "")
    return f"Device plugged in{': ' + when['name'] if when['name'] else ''}"


def add(skill: str, name: str, when: dict, values: dict | None = None) -> dict:
    item = {"id": uuid.uuid4().hex[:12], "skill": skill, "name": name[:80], "when": check(when), "values": values or {}, "on": False}
    with _lock:
        _save([*load(), item])
    return item


def switch(item_id: str, on: bool) -> bool:
    with _lock:
        items = load()
        hit = [i for i in items if i["id"] == item_id]
        for item in hit:
            item["on"] = on
        _save(items)
    return bool(hit)


def remove(item_id: str) -> bool:
    with _lock:
        items = load()
        left = [i for i in items if i["id"] != item_id]
        _save(left)
    return len(left) < len(items)


def plugged() -> set[str]:
    """Names of the devices and drives attached right now."""
    system = platform.system()
    if system == "Linux":
        found = set()
        for product in Path("/sys/bus/usb/devices").glob("*/product"):
            try:
                found.add(product.read_text().strip())
            except OSError:
                continue
        return found
    if system == "Darwin":
        return {p.name for p in Path("/Volumes").iterdir()}
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()  # the watcher runs in its own thread, which Windows does not set up by itself
    service = win32com.client.GetObject("winmgmts:")
    return {str(d.Name) for d in service.ExecQuery("select Name from Win32_PnPEntity where Present = true and PNPClass in ('USB','WPD','DiskDrive','Bluetooth','Camera','Printer')") if d.Name}


def unread(since: float) -> list[dict]:
    """Outlook messages that arrived after `since`: who, subject and id only, never the text."""
    import pythoncom
    import win32com.client

    pythoncom.CoInitialize()
    try:
        inbox = win32com.client.Dispatch("Outlook.Application").GetNamespace("MAPI").GetDefaultFolder(6)
        items = inbox.Items.Restrict("[UnRead] = true and [ReceivedTime] >= '" + time.strftime("%m/%d/%Y %I:%M %p", time.localtime(since - 60)) + "'")
        return [{"id": m.EntryID, "from": f"{m.SenderName} {m.SenderEmailAddress}", "subject": str(m.Subject)} for m in list(items)[:50]]
    finally:
        pythoncom.CoUninitialize()


class Watcher:
    """Looks once a second for what should start. `start(automation, values)` runs the skill."""

    def __init__(self, start, now=time.time, devices=plugged, mail=unread):
        self.start, self.now, self.devices, self.mail = start, now, devices, mail
        self.last: dict[str, float] = {}
        self.files: dict[str, dict[str, tuple[int, float]]] = {}
        self.told: dict[str, set[str]] = {}
        self.attached: set[str] | None = None
        self.begun = now()

    def tick(self) -> None:
        items = [i for i in load() if i["on"]]
        attached = self.devices() if any(i["when"]["kind"] == "device" for i in items) else None
        for item in items:
            for values in getattr(self, "_" + item["when"]["kind"])(item, attached):
                self.start(item, {**item["values"], **values})
        self.attached = attached
        self.files = {k: v for k, v in self.files.items() if any(i["id"] == k for i in items)}

    def _time(self, item: dict, _attached) -> list[dict]:
        when, now = item["when"], self.now()
        if when.get("every"):
            due = now - self.last.setdefault(item["id"], now) >= when["every"] * 60
        else:
            at = time.localtime(now)
            due = DAYS[at.tm_wday] in when["days"] and time.strftime("%H:%M", at) == when["at"] and now - self.last.get(item["id"], 0) > 90
        if due:
            self.last[item["id"]] = now
        return [{}] if due else []

    def _file(self, item: dict, _attached) -> list[dict]:
        found = {}
        for path in Path(item["when"]["folder"]).glob(item["when"]["pattern"]):
            if path.is_file() and not path.name.startswith((".", "~$")) and path.suffix not in (".crdownload", ".part", ".tmp"):
                found[str(path)] = path.stat().st_size
        first = item["id"] not in self.files
        seen, now, new = self.files.setdefault(item["id"], {}), self.now(), []
        for path, size in found.items():
            if first:
                seen[path] = (size, -1)  # already there when the automation started
            elif path not in seen or (seen[path][1] >= 0 and seen[path][0] != size):
                seen[path] = (size, now)
            elif seen[path][1] >= 0 and now - seen[path][1] >= SETTLED:
                seen[path] = (size, -1)
                new.append({"file": path})
        for path in set(seen) - set(found):
            del seen[path]
        return new

    def _email(self, item: dict, _attached) -> list[dict]:
        if self.now() - self.last.get(item["id"], 0) < 30:
            return []
        self.last[item["id"]] = self.now()
        told, new = self.told.setdefault(item["id"], set()), []
        for mail in self.mail(self.begun):
            want = item["when"]
            if mail["id"] in told or want["from"].lower() not in mail["from"].lower() or want["subject"].lower() not in mail["subject"].lower():
                continue
            told.add(mail["id"])
            new.append({"subject": mail["subject"], "sender": mail["from"]})
        return new

    def _device(self, item: dict, attached: set[str]) -> list[dict]:
        if self.attached is None:
            return []
        return [{"device": name} for name in sorted(attached - self.attached) if item["when"]["name"].lower() in name.lower()]
