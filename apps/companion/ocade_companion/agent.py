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

    `run` is the phone tool runner when this Companion drives an iPhone; the computer's tools otherwise.
    """
    goal = task["goal"]
    where = ("Phone: iPhone" if run else
             f"Computer: {platform.system()} {platform.release()}\nWorkspace files:\n{tools.list_files()}")
    run_is_phone = run is not None
    run = run or tools.run
    contents = [{"role": "user", "parts": [{"text": f"Goal: {goal}\n{where}"}]}]
    for step in range(MAX_STEPS):
        try:
            content = _plan(token, task["id"], contents)
        except ApiError as error:
            if error.code.startswith("task_"):  # cancelled from the website
                return "cancelled", "cancelled from ocade.in"
            return _finish(token, task, "failed", f"planning failed: {error.code}")
        if not content or not content.get("parts"):
            return _finish(token, task, "failed", "the model returned no step")
        contents.append(content)
        calls = [part["functionCall"] for part in content["parts"] if "functionCall" in part]
        if not calls:
            contents.append({"role": "user", "parts": [{"text": "Use a tool, or call finish."}]})
            continue
        responses, image = [], None
        for fc in calls:
            name, args = fc.get("name", ""), fc.get("args") or {}
            if name == "finish":
                return _finish(token, task, "done", str(args.get("summary", "done")))
            if name == "fail":
                return _finish(token, task, "failed", str(args.get("reason", "failed")))
            ok, output = run(name, args)
            log(f"[{step + 1}] {name}: {'ok' if ok else 'error'} - {output}")
            call("report", {"task_id": task["id"], "entry": {"step": step + 1, "action": name, "ok": ok,
                                                              "output": output[:300]}}, token)
            responses.append({"functionResponse": {"name": name, "response": {"ok": ok, "output": output}}})
            if ok and name == "screenshot" and not run_is_phone:
                image = {"inlineData": {"mimeType": "image/jpeg", "data": tools.preview(str(args.get("path", "")))}}
        if image:
            _drop_images(contents)  # only the newest screen is worth its size in the request
            responses.append(image)
        contents.append({"role": "user", "parts": responses})
    return _finish(token, task, "failed", f"stopped after {MAX_STEPS} steps")


def _drop_images(contents: list) -> None:
    for turn in contents:
        turn["parts"] = [part for part in turn["parts"] if "inlineData" not in part]


def _finish(token: str, task: dict, status: str, result: str) -> tuple[str, str]:
    try:
        call("report", {"task_id": task["id"], "status": status, "result": result}, token)
    except ApiError:
        pass  # the outcome is still returned locally; the website shows the last reported state
    return status, result
