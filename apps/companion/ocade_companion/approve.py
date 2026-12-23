"""Asking the person: Allow or Deny before a serious action, a list of changes to untick, or "type this yourself".

The question goes to ocade.in (and as a notification to the phone). Without internet the same question opens on this
computer. No answer means no."""

from __future__ import annotations

import time

from . import guard, stop
from .client import ApiError, call

TIMEOUT = 15 * 60


def on_this_computer(title: str, text: str) -> str:
    from .tray import ask

    return "allow" if ask("yes", title, text) == "True" else "deny"


def put(token: str, task_id: str, form: dict, wait=stop.sleep, clock=time.monotonic) -> dict:
    """Sends a form and waits for its answers. {} when nobody answered or the task ended."""
    call("ask", {"task_id": task_id, "form": form}, token)
    started = clock()
    while clock() - started < TIMEOUT:
        reply = call("answers", {"task_id": task_id}, token)
        if reply.get("answers"):
            return reply["answers"]
        if reply.get("status") not in (None, "running"):
            return {}
        wait(0.7)
    return {}


def decide(token: str, task_id: str, need: guard.Need, detail: str) -> str:
    """"allow", "always" or "deny"."""
    if not token:
        return on_this_computer(need.title, detail)
    form = {"kind": "approve", "title": need.title, "text": detail, "app": need.app if need.kind == "app" else "", "fields": []}
    try:
        decision = str(put(token, task_id, form).get("decision", "deny"))
    except ApiError as error:
        if error.code != "network":
            raise
        return on_this_computer(need.title, detail)
    if decision == "always" and need.kind == "app":
        call("rule", {"app": need.app, "rule": "always"}, token)
    return decision if decision in ("allow", "always") else "deny"


def hand_over(token: str, task_id: str, args: dict) -> bool:
    """The person types a password or code themselves. OCADE never sees it. True when they pressed Continue."""
    where = f" in {args['window']}" if args.get("window") else ""
    title = "Your turn"
    text = f"{args.get('what', 'Finish this step')}{where}. Type it on the device itself, not here. OCADE does not read it. Then press Continue."
    if not token:
        return on_this_computer(title, text) == "allow"
    return put(token, task_id, {"kind": "hand_over", "title": title, "text": text, "fields": []}).get("decision") == "allow"


# ---------- ghost preview ----------
WORDS = {"write_file": "Write the file {path}", "create_spreadsheet": "Create the spreadsheet {path}", "video_edit": "Save the video {output}", "render": "Render with {app}",
         "launch_app": "Open {name}", "run_command": "Run: {command}", "type_text": "Type: {text}", "press_keys": "Press {keys}", "mcp": "Use the tool server {server}: {tool}",
         "tap": "Tap {label}", "click": "Click {label}", "open_path": "Open {path}", "open_folder": "Open the folder {path}", "focus_window": "Switch to {title}"}


def words(name: str, args: dict, label: str = "") -> str:
    """One step in plain words, exactly as it will run."""
    a = {k: ("+".join(map(str, v)) if isinstance(v, list) else str(v)) for k, v in args.items()} | {"label": f"“{label}”" if label else "a place on the screen"}
    if name == "invoke":
        target = f"“{label or a.get('name', '')}”" + (f" in {a['window']}" if a.get("window") else "")
        return f"Fill {target} with: {a.get('value', '')}" if args.get("action") == "set" else f"Press {target}"
    if name == "browser":
        target = f"“{label or a.get('target', '')}”"
        return {"open": f"Open the page {a.get('url', '')}", "click": f"Press {target} on the page", "fill": f"Fill {target} on the page with: {a.get('text', '')}" + (" and send the form" if args.get("submit") else "")}.get(
            str(args.get("action")), "Read the page")
    if name == "office":
        return f"{str(args.get('action', 'Edit')).capitalize()} {a.get('cell', '')} in {a.get('path', '')}".replace("  ", " ")
    template = WORDS.get(name)
    try:
        return template.format_map(a)[:400] if template else name.replace("_", " ").capitalize()
    except KeyError:
        return name.replace("_", " ").capitalize()


def preview(token: str, task_id: str, steps: list[tuple[str, dict]], title: str = "Check before OCADE starts") -> list[int] | None:
    """Shows every change a plan would make, each with a tick. Returns the numbers the person kept, or None for "no"."""
    from . import secrets

    lines = [secrets.mask(words(name, args)) for name, args in steps]
    if not token:
        return list(range(len(steps))) if on_this_computer(title, "\n".join(f"{i + 1}. {line}" for i, line in enumerate(lines))) == "allow" else None
    fields = [{"name": f"s{i}", "label": line[:300], "type": "checkbox", "value": True} for i, line in enumerate(lines)]
    answers = put(token, task_id, {"kind": "preview", "title": title, "text": "Nothing has changed yet. Untick what you do not want.", "fields": fields})
    if answers.get("decision") != "allow":
        return None
    return [i for i in range(len(steps)) if str(answers.get(f"s{i}", True)).lower() not in ("false", "")]
