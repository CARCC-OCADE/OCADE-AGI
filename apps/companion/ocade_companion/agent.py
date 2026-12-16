"""Runs one task: Gemini (through ocade-app) plans each step, the tools carry it out."""

from __future__ import annotations

import platform
import time

from . import tools
from .client import ApiError, call

MAX_STEPS = 30
RETRYABLE = {"network", "unavailable"}


def _plan(token: str, task_id: str, contents: list) -> dict | None:
    """One planning call, retried twice when the network, the edge worker (5xx) or the model provider is briefly down."""
    for attempt in range(3):
        try:
            return call("step", {"task_id": task_id, "contents": contents}, token)["content"]
        except ApiError as error:
            if (error.code not in RETRYABLE and error.status < 500) or attempt == 2:
                raise
            time.sleep(10 * (attempt + 1))


def run_task(token: str, task: dict, log=print, run=None) -> tuple[str, str]:
    """Returns (status, result) after reporting the outcome to ocade.in.

    `run` is the phone tool runner when this Companion drives a phone; the computer's tools otherwise.
    A task sent with team on is split between several agents (see team.py).
    """
    if task.get("team") and run is None:
        from .team import run_team

        status, result = run_team(token, task, log)
    else:
        status, result = work(token, task["id"], task["goal"], run=run, log=log)
    if status == "cancelled":
        return status, result
    return _finish(token, task, status, result)


def work(token: str, task_id: str, goal: str, run=None, log=print, role: str = "") -> tuple[str, str]:
    """One agent's loop on one goal: plan a step, act, repeat. Returns (status, result) without finishing the task."""
    where = ("Phone: the user's phone, controlled by touch" if run else
             f"Computer: {platform.system()} {platform.release()}\nWorkspace files:\n{tools.list_files()}")
    run_is_phone = run is not None
    run = run or tools.run
    contents = [{"role": "user", "parts": [{"text": f"Goal: {goal}\n{where}"}]}]
    label = f"{role} · " if role else ""
    seen = ""
    for step in range(MAX_STEPS):
        try:
            content = _plan(token, task_id, contents)
        except ApiError as error:
            if error.code.startswith("task_"):  # cancelled from the website
                return "cancelled", "cancelled from ocade.in"
            return "failed", f"planning failed: {error.code}"
        if not content or not content.get("parts"):
            return "failed", "the model returned no step"
        contents.append(content)
        calls = [part["functionCall"] for part in content["parts"] if "functionCall" in part]
        if not calls:
            contents.append({"role": "user", "parts": [{"text": "Use a tool, or call finish."}]})
            continue
        responses, image = [], None
        for fc in calls:
            name, args = fc.get("name", ""), fc.get("args") or {}
            if name == "finish":
                return "done", str(args.get("summary", "done"))
            if name == "fail":
                return "failed", str(args.get("reason", "failed"))
            ok, output = run(name, args)
            log(f"[{label}{step + 1}] {name}: {'ok' if ok else 'error'} - {output}")
            call("report", {"task_id": task_id, "entry": {"step": step + 1, "action": name, "ok": ok,
                                                          "note": label + describe(name, args), "output": output[:300]}}, token)
            responses.append({"functionResponse": {"name": name, "response": {"ok": ok, "output": output}}})
            if ok and name == "screenshot" and not run_is_phone:
                image = {"inlineData": {"mimeType": "image/jpeg", "data": tools.preview(str(args.get("path", "")))}}
        if image:
            _drop_images(contents)  # only the newest screen is worth its size in the request
            responses.append(image)
            # An unchanged screen after actions means they had no visible effect: say so, or the
            # planner keeps repeating them against a window that is not responding.
            if image["inlineData"]["data"] == seen:
                responses.append({"text": "This screenshot is identical to your previous one: nothing on screen changed. "
                                          "If the goal's steps are done, call finish."})
            seen = image["inlineData"]["data"]
        contents.append({"role": "user", "parts": responses})
    return "failed", f"stopped after {MAX_STEPS} steps"


PHRASES = {
    "read_screen": "Looking at the screen", "screenshot": "Looking at the screen", "launch_app": "Opening {name}",
    "open_folder": "Opening {path}", "open_path": "Opening {path}", "click": "Clicking", "type_text": "Typing",
    "press_keys": "Pressing {keys}", "scroll": "Scrolling {direction}", "focus_window": "Switching to {title}",
    "create_spreadsheet": "Building {path}", "write_file": "Writing {path}", "read_file": "Reading {path}",
    "list_files": "Checking the workspace", "wait": "Waiting", "tap": "Tapping", "swipe": "Swiping {direction}",
    "press": "Pressing {key}", "open_app": "Opening {name}", "invoke": "Using {name}", "video_edit": "Editing video {output}",
}


def describe(name: str, args: dict) -> str:
    """The one-line, present-tense status the website shows while a step runs."""
    values = {k: ("+".join(map(str, v)) if isinstance(v, list) else str(v))[:60] for k, v in args.items()}
    try:
        return PHRASES[name].format_map(values)
    except (KeyError, IndexError):
        return PHRASES.get(name, "Working").split(" {")[0]


def _drop_images(contents: list) -> None:
    for turn in contents:
        turn["parts"] = [part for part in turn["parts"] if "inlineData" not in part]


def _finish(token: str, task: dict, status: str, result: str) -> tuple[str, str]:
    try:
        call("report", {"task_id": task["id"], "status": status, "result": result}, token)
    except ApiError:
        pass  # the outcome is still returned locally; the website shows the last reported state
    return status, result
