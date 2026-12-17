"""Runs one task: Gemini (through ocade-app) plans each step, the tools carry it out."""

from __future__ import annotations

import platform
import subprocess
import time

from . import memory, receipt, tools
from .client import ApiError, call

MAX_STEPS = 80  # big jobs (a whole 3D model, a long edit) need room; the planner finishes as soon as it is done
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


def terminal_shell(task: dict) -> str:
    """A command typed in MADEE's terminal arrives as a task whose scope is ["terminal:SHELL"]: it runs as-is in
    that shell, with no model in between, and its output is the result."""
    from .command import SHELLS

    scope = task.get("scope") or []
    name = scope[0][9:] if len(scope) == 1 and str(scope[0]).startswith("terminal:") else ""
    return name if name in SHELLS or name == "default" else ""


def run_task(token: str, task: dict, log=print, run=None) -> tuple[str, str]:
    """Returns (status, result) after reporting the outcome to ocade.in.

    `run` is the phone tool runner when this Companion drives a phone; the computer's tools otherwise.
    A task sent with team on is split between several agents (see team.py).
    """
    shell = terminal_shell(task)
    if shell and run is None:
        from .command import run_command

        try:
            out = run_command(task["goal"], timeout=600, shell=shell)
            return _finish(token, task, "done", out)
        except (OSError, subprocess.SubprocessError) as error:
            return _finish(token, task, "failed", f"{shell}: {error}")
    if task.get("team") and run is None:
        from .team import run_team

        status, result = run_team(token, task, log)
    else:
        status, result = work(token, task["id"], task["goal"], run=run, log=log)
    if run is None:  # computer tasks, cancelled ones included, leave a receipt in the workspace
        try:
            proof = receipt.write(task, status, result)
            if status != "cancelled":
                result += f"\n\nProof receipt: {proof} in the OCADE workspace."
        except OSError as error:
            log(f"receipt not saved: {error}")
    if status == "cancelled":
        return status, result
    return _finish(token, task, status, result)


def work(token: str, task_id: str, goal: str, run=None, log=print, role: str = "") -> tuple[str, str]:
    """One agent's loop on one goal: plan a step, act, repeat. Returns (status, result) without finishing the task."""
    where = ("Phone: the user's phone, controlled by touch" if run else
             f"Computer: {platform.system()} {platform.release()}\nWorkspace files:\n{tools.list_files()}")
    run_is_phone = run is not None
    run = run or tools.run
    label = f"{role} · " if role else ""
    done_steps: list[tuple[str, dict]] = []
    hint = ""
    if not run_is_phone:
        finished, hint = _replay(token, task_id, goal, run, log, label, done_steps)
        if finished:
            return finished
    contents = [{"role": "user", "parts": [{"text": f"Goal: {goal}\n{where}{hint}"}]}]
    seen = ""
    for step in range(MAX_STEPS):
        try:
            content = _plan(token, task_id, recent(contents))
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
                summary = str(args.get("summary", "done"))
                if not run_is_phone:
                    memory.learn(goal, done_steps, summary)
                return "done", summary
            if name == "fail":
                return "failed", str(args.get("reason", "failed"))
            if name == "ask_person":
                answers = ask_person(token, task_id, args, log)
                responses.append({"functionResponse": {"name": name, "response": answers}})
                continue
            if name == "plan":  # the agent's own running plan: shown on ocade.in, nothing to run
                steps = [str(s)[:200] for s in (args.get("steps") or [])][:20]
                note = f"Plan: {len(steps)} steps" + (f", next: {steps[0]}" if steps else "")
                log(f"[{label}{step + 1}] plan - " + " | ".join(steps))
                call("report", {"task_id": task_id, "entry": {"step": step + 1, "action": "plan", "ok": True,
                                                              "note": label + note, "output": "\n".join(steps)[:300]}}, token)
                responses.append({"functionResponse": {"name": name, "response": {"ok": True, "output": "Plan noted. Carry on."}}})
                continue
            began = time.monotonic()
            ok, output = run(name, args)
            receipt.record(task_id, role, name, args, ok, output, time.monotonic() - began)
            if ok:
                done_steps.append((name, args))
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


ASK_TIMEOUT = 15 * 60


def ask_person(token: str, task_id: str, form: dict, log=print, wait=time.sleep, clock=time.monotonic) -> dict:
    """Shows a form's fields in the side panel on ocade.in and waits for the person's answers."""
    call("ask", {"task_id": task_id, "form": form}, token)
    call("report", {"task_id": task_id, "entry": {"action": "ask_person", "ok": True,
                                                  "note": "Waiting for your details: " + str(form.get("title", ""))[:80]}}, token)
    log("waiting for the person's answers")
    started = clock()
    while clock() - started < ASK_TIMEOUT:
        reply = call("answers", {"task_id": task_id}, token)
        if reply.get("answers"):
            return {"ok": True, "answers": reply["answers"]}
        if reply.get("status") not in (None, "running"):
            return {"ok": False, "output": "the task was stopped"}
        wait(2)
    return {"ok": False, "output": "no answer in 15 minutes; fill what you can and say what is missing"}


def _replay(token: str, task_id: str, goal: str, run, log, label: str, done_steps: list) -> tuple[tuple | None, str]:
    """Runs a remembered routine for this goal. Returns (("done", summary), "") when it finished, or
    (None, a note for the planner) when there was none or a step failed."""
    routine = memory.recall(goal)
    if routine is None:
        return None, ""
    started = time.monotonic()
    for i, (name, args) in enumerate(routine["steps"]):
        began = time.monotonic()
        ok, output = run(name, args)
        receipt.record(task_id, label.removesuffix(" · "), name, args, ok, output, time.monotonic() - began)
        log(f"[{label}memory {i + 1}] {name}: {'ok' if ok else 'error'} - {output}")
        call("report", {"task_id": task_id, "entry": {"step": i + 1, "action": name, "ok": ok,
                                                      "note": label + "From memory: " + describe(name, args),
                                                      "output": output[:300]}}, token)
        if not ok:
            memory.forget(goal)
            return None, (f"\nOCADE replayed {i} remembered steps for this goal, then {name} failed: {output[:300]}. "
                          "Check the current state and finish the goal from here.")
        done_steps.append((name, args))
    took = time.monotonic() - started
    return ("done", f"{routine['summary']} (repeated from memory in {took:.1f}s, no model call)"), ""


PHRASES = {
    "read_screen": "Looking at the screen", "screenshot": "Looking at the screen", "launch_app": "Opening {name}",
    "open_folder": "Opening {path}", "open_path": "Opening {path}", "click": "Clicking", "type_text": "Typing",
    "press_keys": "Pressing {keys}", "scroll": "Scrolling {direction}", "focus_window": "Switching to {title}",
    "create_spreadsheet": "Building {path}", "write_file": "Writing {path}", "read_file": "Reading {path}",
    "list_files": "Checking the workspace", "wait": "Waiting", "tap": "Tapping", "swipe": "Swiping {direction}",
    "press": "Pressing {key}", "open_app": "Opening {name}", "invoke": "Using {name}", "video_edit": "Editing video {output}",
    "browser": "Browsing in the background", "office": "Working in {app} in the background",
    "render": "Rendering in {app}", "run_command": "Running a command", "mcp": "Using a tool server",
}


def describe(name: str, args: dict) -> str:
    """The one-line, present-tense status the website shows while a step runs."""
    if name == "office":  # "Filling C4 in staff.xlsx": the web view puts this agent's cursor on that cell
        from .cursors import doing

        text = doing(name, args)
        return (text[:1].upper() + text[1:] + f" in {args.get('path', '')}")[:60]
    values = {k: ("+".join(map(str, v)) if isinstance(v, list) else str(v))[:60] for k, v in args.items()}
    try:
        return PHRASES[name].format_map(values)
    except (KeyError, IndexError):
        return PHRASES.get(name, "Working").split(" {")[0]


KEEP_TURNS = 60


def recent(contents: list, keep: int = KEEP_TURNS) -> list:
    """The goal plus the newest turns, so a long task stays inside the server's request cap. The kept tail starts
    on a model turn, so every functionCall still meets its functionResponse."""
    if len(contents) <= keep + 1:
        return contents
    tail = contents[-keep:]
    while tail and tail[0].get("role") != "model":
        tail = tail[1:]
    skipped = len(contents) - 1 - len(tail)
    goal = {"role": "user", "parts": [*contents[0]["parts"], {"text": f"({skipped // 2} earlier steps are done and not shown; "
                                                                       "carry on from the latest result.)"}]}
    return [goal, *tail]


def _drop_images(contents: list) -> None:
    for turn in contents:
        turn["parts"] = [part for part in turn["parts"] if "inlineData" not in part]


def _finish(token: str, task: dict, status: str, result: str) -> tuple[str, str]:
    try:
        call("report", {"task_id": task["id"], "status": status, "result": result}, token)
    except ApiError:
        pass  # the outcome is still returned locally; the website shows the last reported state
    return status, result
