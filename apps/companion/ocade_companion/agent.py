"""Runs one task: the model (through ocade-app) plans steps, this computer checks each one, carries it out and
verifies the result. Saved skills run with no model at all."""

from __future__ import annotations

import json
import platform
import subprocess
import time

from . import approve, browser, guard, journal, receipt, skills, stop, tools, undo, verify
from .client import ApiError, call
from .report import Reporter, Stats

MAX_STEPS = 80  # big jobs (a whole 3D model, a long edit) need room; the planner finishes as soon as it is done
RETRYABLE = {"unavailable"}
OFFLINE_LIMIT = 30 * 60  # how long a task waits for the internet to come back before it gives up
NOT_CHANGING = skills.LOOK | {"ask_pc", "ask_person", "hand_over"}
SERIOUS = set(guard.FATAL_KINDS)


class Shared:
    """What every agent on one task shares: the person's permissions, the speed numbers and the progress queue."""

    def __init__(self, token: str, task_id: str, session: guard.Session | None = None):
        self.session = session or guard.Session()
        self.stats = Stats()
        self.reporter = Reporter(token, task_id, lambda *a: call(*a))


_shared: dict[str, Shared] = {}


def shared(token: str, task_id: str) -> Shared:
    return _shared.setdefault(task_id, Shared(token, task_id))


def _plan(token: str, task_id: str, contents: list) -> dict | None:
    """One planning call. Lost internet is waited out; a busy server or provider is retried twice."""
    tries, wait, started = 0, 1.0, time.monotonic()
    while True:
        try:
            return stop.waiting(call, "step", {"task_id": task_id, "contents": contents}, token)["content"]
        except ApiError as error:
            if error.code == "network" and time.monotonic() - started < OFFLINE_LIMIT:
                stop.sleep(wait)
                wait = min(wait * 2, 30)
                continue
            tries += 1
            if (error.code not in RETRYABLE and error.status < 500) or tries == 3:
                raise
            stop.sleep(5 * tries)


def terminal_shell(task: dict) -> str:
    """A command typed in MADEE's terminal arrives as a task whose scope is ["terminal:SHELL"]: it runs as-is in
    that shell, with no model in between, and its output is the result."""
    from .command import SHELLS

    scope = task.get("scope") or []
    name = scope[0][9:] if len(scope) == 1 and str(scope[0]).startswith("terminal:") else ""
    return name if name in SHELLS or name == "default" else ""


def _direct(token: str, task: dict) -> tuple[str, str] | None:
    """Work that needs no model: a terminal command, or a do: action such as undo or a saved skill."""
    scope = task.get("scope") or []
    if len(scope) == 1 and str(scope[0]).startswith("do:"):
        from .local import do

        return do(token, task, str(scope[0])[3:])
    shell = terminal_shell(task)
    if not shell:
        return None
    if journal.begun(task["id"]):
        return "failed", "OCADE restarted while this command ran. It was not run a second time. Check what it did, then send it again if you need to."
    from .command import run_command

    try:
        return "done", run_command(task["goal"], timeout=600, shell=shell)
    except (OSError, subprocess.SubprocessError) as error:
        return "failed", f"{shell}: {error}"


def run_task(token: str, task: dict, log=print, run=None, rules: dict | None = None) -> tuple[str, str]:
    """Returns (status, result) after reporting the outcome to ocade.in.

    `run` is the phone tool runner when this Companion drives a phone; the computer's tools otherwise.
    A task sent with team on is split between several agents (see team.py).
    """
    stop.bind(task["id"])
    scope = tuple(str(s) for s in task.get("scope") or [])
    if task.get("background"):
        tools.QUIET.add(task["id"])
    both = _shared[task["id"]] = Shared(token, task["id"], guard.Session(rules or {}, str(task.get("permission") or "auto"), scope))
    try:
        direct = _direct(token, task) if run is None else None
        if direct:
            journal.clear(task["id"])
            return _finish(token, task, *direct, undo.summary(task["id"]) if undo.entries(task["id"]) else None)
        if task.get("team") and run is None:
            from .team import run_team

            status, result = run_team(token, task, log)
        else:
            status, result = work(token, task["id"], task["goal"], run=run, log=log)
    except stop.Stopped:
        status, result = "cancelled", "Stopped. Finished steps stay done."
    except Exception as error:  # health: allow BLE001 -- the person sees why instead of a task that never ends
        gone = isinstance(error, ApiError) and error.code.startswith("task_")
        status, result = ("cancelled", "cancelled from ocade.in") if gone else ("failed", f"This task ended early: {error or type(error).__name__}")
    finally:
        both.reporter.flush()
        tools.QUIET.discard(task["id"])
        stop.forget(task["id"])
        _shared.pop(task["id"], None)
    if run is None:  # computer tasks, cancelled ones included, leave a receipt in the workspace
        try:
            proof = receipt.write(task, status, result)
            if status != "cancelled":
                result += f"\n\nProof receipt: {proof} in the OCADE workspace."
        except OSError as error:
            log(f"receipt not saved: {error}")
    journal.clear(task["id"])
    if status == "cancelled":
        if token and run is None:  # stopped here without internet: ocade.in must not hand it out again as unfinished
            journal.keep_outcome({"task_id": task["id"], "status": "failed", "result": result})
        return status, result
    return _finish(token, task, status, result, both.stats.body() | (undo.summary(task["id"]) if run is None else {}))


def work(token: str, task_id: str, goal: str, run=None, log=print, role: str = "") -> tuple[str, str]:
    """One agent's loop on one goal: plan a step, act, repeat. Returns (status, result) without finishing the task."""
    if not stop.current():
        stop.bind(task_id)
    return Agent(token, task_id, goal, run, log, role).go()


class Agent:
    def __init__(self, token: str, task_id: str, goal: str, run=None, log=print, role: str = ""):
        self.token, self.task_id, self.goal, self.log, self.role = token, task_id, goal, log, role
        self.phone = run is not None
        self.run = run or (lambda name, args: tools.run(name, args))
        self.facts = getattr(run, "facts", None) or ((lambda name, args: {}) if self.phone else tools.facts)
        self.shared = shared(token, task_id)
        self.label = f"{role} · " if role else ""
        self.steps: list[dict] = []
        self.contents: list = []
        self.seen = self.expected = ""
        self.approved: dict[int, str] = {}
        self.replies: list[dict] = []  # answers to the current reply's calls so far, kept for a restart
        self.refused_finish = 0
        self.page = ""  # the address of the page the first plan was given
        self.first, self.early = 0, False  # this reply's first step, and whether finish is in the same reply
        self.before: str | None = None  # then: the page just before the reply's last press
        self.private: list[str] = []  # what was read on this computer: it must not leave inside a web address
        self.journal = journal.Journal(task_id, role)

    # ---------- the loop ----------
    def go(self) -> tuple[str, str]:
        saved = self.journal.load()
        if saved and saved["contents"]:
            self.steps, self.contents = saved["steps"], [*saved["contents"], journal.interrupted(saved)]
            self.say("resume", "Carrying on after a restart")
        else:
            if saved:  # cut off inside a saved skill
                self.steps, finished, hint = saved["steps"], None, journal.cut_skill(saved)
            else:
                finished, hint = self.replay()
            if finished:
                self.journal.done()
                return finished
            where = ("Phone: the user's phone, controlled by touch" if self.phone else
                     f"Computer: {platform.system()} {platform.release()}\nWorkspace files:\n{tools.list_files()}{EARLY_FINISH}{self.open_page()}")
            self.contents = [{"role": "user", "parts": [{"text": f"Goal: {self.goal}\n{where}{hint}"}]}]
        outcome = self.loop()
        self.journal.done()
        self.shared.reporter.flush()
        return outcome

    def open_page(self) -> str:
        """The page OCADE's own browser still shows from the task before, so that the first plan can already act on it.
        Only when this task may use that site without a question: otherwise the page stays unmentioned."""
        look = {"action": "look"}
        if not browser.left_open():
            return ""
        ok, page = tools.run("browser", look)
        seen = self.facts("browser", look) if ok else {}
        if not str(seen.get("url", "")).startswith("http") or guard.check(self.shared.session, "browser", look, _facts(seen)) is not None:
            return ""
        self.page = seen["url"]
        return "\nStill open in your browser from the task before (use it only if this goal is about it):\n" + json.dumps(guard.wrap("browser", page))

    def loop(self) -> tuple[str, str]:
        for _ in range(MAX_STEPS):
            stop.check()
            try:
                content = _plan(self.token, self.task_id, recent(self.contents))
            except ApiError as error:
                if error.code == "task_budget":
                    return "failed", "Stopped: this task reached the limit of model calls you set. Finished steps stay done."
                if error.code.startswith("task_"):  # cancelled from the website
                    return "cancelled", "cancelled from ocade.in"
                return "failed", f"planning failed: {error.code}"
            if not content or not content.get("parts"):
                return "failed", "the model returned no step"
            self.contents.append(content)
            calls = [part["functionCall"] for part in content["parts"] if "functionCall" in part]
            if not calls:
                self.contents.append({"role": "user", "parts": [{"text": "Use a tool, or call finish."}]})
                continue
            outcome = self.turn(calls)
            if outcome:
                return outcome
            self.journal.save(self.contents, self.steps)
        return "failed", f"stopped after {MAX_STEPS} steps"

    def turn(self, calls: list[dict]) -> tuple[str, str] | None:
        """Carries out one reply's calls in order. When the screen is not as expected, the rest goes back to the planner."""
        responses, picture, halted = [], None, ""
        self.replies = responses
        self.approved, self.expected = {}, ""
        self.first, self.early, self.before = len(self.steps), any(c.get("name") == "finish" for c in calls), None
        kept = self.preview(calls)
        for i, fc in enumerate(calls):
            stop.check()
            name, args = fc.get("name", ""), fc.get("args") or {}
            if halted:
                reply = {"ok": False, "output": f"not run: {halted}"}
            elif i not in kept:
                reply = {"ok": False, "output": "not run: the person unticked this step. Do not do it another way."}
            elif name in ("finish", "fail"):
                outcome = self.end(name, args)
                if isinstance(outcome, tuple):
                    return outcome
                reply, halted = {"ok": False, "output": outcome}, "the result was not verified yet"
            else:
                reply, halted = self.call(i, name, args)
            responses.append({"functionResponse": {"name": name, "response": reply}})
            if reply.get("ok") and name == "screenshot" and not self.phone:
                picture = tools.preview(str(args.get("path", "")))
        if picture:
            self.picture(responses, picture)
        self.contents.append({"role": "user", "parts": responses})
        return None

    def end(self, name: str, args: dict):
        if name == "fail":
            return "failed", str(args.get("reason", "failed"))
        wrong = [] if self.phone else verify.problems(self.steps)
        if wrong:
            self.refused_finish += 1
            if self.refused_finish > 2:
                return "failed", "The result could not be verified: " + "; ".join(wrong)
            return "Not finished yet: " + "; ".join(wrong)
        summary = str(args.get("summary", "done"))
        expect = [str(w) for w in args.get("expect") or [] if str(w).strip()]
        mine = [] if self.phone else self.steps[self.first:]
        page = str(self.replies[-1]["functionResponse"]["response"].get("untrusted", "")) if self.replies else ""
        if why := verify.unseen(mine, page, self.before, expect):
            return "Not finished yet: " + why + "."
        if not self.phone and not tools.on_copy():
            skills.learn(self.goal, self.whole(), summary)
        proof = verify.changed_page(mine) and f"\nChecked on the page: {', '.join(expect)}."
        return "done", summary + (proof or "")

    def whole(self) -> list[dict]:
        """The finished steps as a skill needs them: one that began on a page already open has to open it first."""
        web = next((s for s in self.steps if s["name"] == "browser"), None)
        if web is None or web["args"].get("action") == "open":
            return self.steps
        if not self.page:
            return []  # nobody knows which page it was, so there is nothing safe to repeat
        return [{"name": "browser", "args": {"action": "open", "url": self.page}, "ok": True}, *self.steps]

    def call(self, i: int, name: str, args: dict) -> tuple[dict, str]:
        """One tool call. Returns (the model's answer, why the calls after it must not run or "")."""
        if name == "ask_person":
            return ask_person(self.token, self.task_id, args, self.log), ""
        if name == "hand_over":
            self.say(name, "Waiting for you to finish a step")
            ok = approve.hand_over(self.token, self.task_id, args)
            self.steps.append({"name": name, "args": args, "ok": ok})
            return {"ok": ok, "output": "The person did it. Go on without reading what they typed." if ok else "The person did not do it."}, "" if ok else "the person did not finish their step"
        if name == "plan":  # the agent's own running plan: shown on ocade.in, nothing to run
            steps = [str(s)[:200] for s in (args.get("steps") or [])][:20]
            self.log(f"[{self.label}{len(self.steps) + 1}] plan - " + " | ".join(steps))
            self.say("plan", f"Plan: {len(steps)} steps" + (f", next: {steps[0]}" if steps else ""), "\n".join(steps))
            return {"ok": True, "output": "Plan noted. Carry on."}, ""
        moved = self.moved(name, args)
        if moved:
            return {"ok": False, "output": f"not run: {moved}"}, moved
        ok, output = self.act(name, args, self.approved.get(i, ""))
        return {"ok": ok, **guard.wrap(name, output)}, "" if ok else "the step before it did not work"

    # ---------- one step ----------
    def act(self, name: str, args: dict, approved: str = "") -> tuple[bool, str]:
        """Checks, asks, backs up, runs and records one step."""
        seen = self.facts(name, args)
        facts = _facts(seen)
        kind = self.kind(name, args, facts)
        refusal = self.permit(name, args, facts, approved)
        if refusal:
            self.record(name, args, False, refusal, 0, kind)
            return False, refusal
        if not self.phone and tools.busy(name, args, seen):
            output = "the person is using that window right now. Do another part first, then come back to this step."
            self.record(name, args, False, output, 0, kind)
            return False, output
        self.journal.save(self.contents, self.steps, {"name": name, "args": args}, self.replies)
        if self.early and name == "browser" and (args.get("action") == "click" or args.get("submit")):
            self.before = browser.text()
        stop.check()  # Stop may have been pressed while a question was open
        began = time.monotonic()
        if self.phone:
            ok, output = self.run(name, args)
        else:
            with undo.Change(self.task_id, len(self.steps) + 1, name, args, kind if kind in SERIOUS else "", self.role) as change:
                change.before = seen.get("value", "")
                ok, output = self.run(name, args)
                change.after = output if name in ("invoke", "browser", "run_command") else ""
        self.record(name, args, ok, output, time.monotonic() - began, kind if ok else "", seen)
        self.expected = self.state(name)
        if ok and name in guard.UNTRUSTED - {"browser"}:
            self.private = [*self.private[-40:], output[:20_000]]
        return ok, output

    def permit(self, name: str, args: dict, facts: guard.Facts, approved: str = "") -> str:
        """"" when the step may run, else the reason it may not."""
        session = self.shared.session
        leaking = self.leaking(name, args, facts)
        for _ in range(3):  # at most: the app, then the serious action
            answer = guard.check(session, name, args, facts) or (guard.Need("send", "OCADE wants to open a web address that holds text from this computer", facts.app) if leaking else None)
            if answer is None or isinstance(answer, str):
                return answer or ""
            if answer.kind == approved:
                return ""
            with approve.turn(self.task_id):
                if answer.kind == "app" and guard.check(session, name, args, facts) != answer:
                    continue  # another agent of this task got the answer while this one waited
                self.say("approve", "Waiting for you: " + answer.title)
                decision = approve.decide(self.token, self.task_id, answer, self.detail(name, args, facts))
                allowed = guard.settle(session, answer, decision)
            if not allowed:
                return "the person said no. Do not try to do this another way; go on without it or call fail."
            if answer.kind != "app":
                return ""
        return "" if answer is None else "the person was asked too often about this step"

    def leaking(self, name: str, args: dict, facts: guard.Facts) -> bool:
        """True when this step would carry text read on this computer out inside a web address. A link that stands in
        that text as it is tells its site nothing new."""
        return any(guard.leaks(url, self.private) for url in guard.addresses(name, args, facts) if not any(url in text for text in self.private))

    def kind(self, name: str, args: dict, facts: guard.Facts) -> str:
        return guard.sensitive(name, args, facts) or ("send" if self.leaking(name, args, facts) else "")

    def detail(self, name: str, args: dict, facts: guard.Facts) -> str:
        from . import secrets

        return secrets.mask(f"{approve.words(name, args, facts.label)}\nFor your task: {self.goal[:300]}")

    def preview(self, calls: list[dict]) -> set[int]:
        """The ghost preview: a reply with a serious step among others, or any change in "Ask first" mode, is shown whole
        before it starts. Returns the numbers of the calls that may run."""
        everything = set(range(len(calls)))
        changing = [i for i in everything if calls[i].get("name") not in NOT_CHANGING | {"finish", "fail"}]
        facts = {i: _facts(self.facts(calls[i]["name"], calls[i].get("args") or {})) for i in changing}
        kinds = {i: self.kind(calls[i]["name"], calls[i].get("args") or {}, facts[i]) for i in changing}
        serious = [i for i in changing if kinds[i] in SERIOUS]
        ask_all = self.shared.session.permission == "ask" and changing
        if not ask_all and not (serious and len(changing) > 1):
            return everything
        self.say("preview", "Waiting for you to check the changes")
        kept = approve.preview(self.token, self.task_id, [(calls[i]["name"], calls[i].get("args") or {}, facts[i].label) for i in changing])
        allowed = {changing[k] for k in kept or []}
        self.approved = {i: kinds[i] for i in allowed if kinds[i]}
        return (everything - set(changing)) | allowed

    def state(self, name: str) -> str:
        """The page or app in front, to compare before the next step of the same reply."""
        if self.phone:
            return ""
        seen = tools.facts("browser", {"action": "read"}) if name == "browser" else {"window": tools.screen.where()[0]} if name in tools.SCREEN | {"invoke"} else {}
        return guard.site(seen["url"]) if seen.get("url") else str(seen.get("window", ""))

    def moved(self, name: str, args: dict) -> str:
        """Why a follow-up step must wait: something else came to the front, or the page went to another site."""
        if not self.expected or args.get("window") or (name == "browser" and args.get("action") == "open") or name in ("launch_app", "focus_window", "read_screen"):
            return ""
        now = self.state(name)
        app = lambda title: guard.app_of("invoke", {}, guard.Facts(window=title))
        if not now or now == self.expected or (name != "browser" and app(now) == app(self.expected)):
            return ""
        return f"the screen changed (expected {self.expected[:60]!r}, now {now[:60]!r}). Look again before going on."

    def record(self, name: str, args: dict, ok: bool, output: str, seconds: float, kind: str = "", seen: dict | None = None) -> None:
        step = {"name": name, "args": args, "ok": ok, "kind": kind, "window": (seen or {}).get("window", ""), "role": (seen or {}).get("role", "")}
        self.steps.append(step)
        receipt.record(self.task_id, self.role, name, args, ok, output, seconds)
        if ok:
            self.shared.stats.step(name, args)
        self.log(f"[{self.label}{len(self.steps)}] {name}: {'ok' if ok else 'error'} - {guard.secrets.mask(output)}")
        self.say(name, describe(name, args), output, ok)

    def say(self, action: str, note: str, output: str = "", ok: bool = True) -> None:
        self.shared.reporter.add({"step": len(self.steps), "action": action, "ok": ok, "note": self.label + note, "output": output})

    def picture(self, responses: list, data: str) -> None:
        for turn in self.contents:  # only the newest screen is worth its size in the request
            turn["parts"] = [part for part in turn["parts"] if "inlineData" not in part]
        responses.append({"inlineData": {"mimeType": "image/jpeg", "data": data}})
        # An unchanged screen after actions means they had no visible effect: say so, or the
        # planner keeps repeating them against a window that is not responding.
        if data == self.seen:
            responses.append({"text": "This screenshot is identical to your previous one: nothing on screen changed. "
                                      "If the goal's steps are done, call finish."})
        self.seen = data

    # ---------- saved skills ----------
    def replay(self) -> tuple[tuple | None, str]:
        """Runs a saved skill for this goal. Returns (("done", summary), ""), or (None, a note for the planner)."""
        skill = None if self.phone else skills.for_goal(self.goal)
        return self.play(skill, {}) if skill else (None, "")

    def play(self, skill: dict, given: dict) -> tuple[tuple | None, str]:
        """A skill's steps with no model. Stops at the first step that does not fit the screen, after trying to repair it."""
        started, notes = time.monotonic(), []
        values = skills.with_defaults(skill, given)
        steps = [{**s, "args": skills.fill(s["args"], values)} for s in skill["steps"]]
        self.shared.stats.from_skill = True
        kept = self.preview([{"name": s["name"], "args": s["args"]} for s in steps])
        if len(kept) < len(steps):
            return ("failed", "Nothing was run: you did not approve every step of this skill."), ""
        for i, step in enumerate(steps):
            stop.check()
            ok, output = self.fits(step)
            if ok:
                ok, output = self.act(step["name"], step["args"], self.approved.get(i, ""))
            if not ok and (fixed := self.repair(skill, i, step)):
                notes.append(fixed[1])
                ok, output = self.act(fixed[0]["name"], fixed[0]["args"])
                if ok:
                    skills.repaired(skill, i, fixed[2])
            if not ok:
                return None, (f"\nOCADE ran {i} of {len(steps)} steps of the saved skill {skill['name']!r} for this goal, then {step['name']} did not work: "
                              f"{output[:300]}. Those {i} steps are done. Check the current state and finish the goal from here.")
        skill["runs"] = skill.get("runs", 0) + 1
        skills.put(skill)
        took = time.monotonic() - started
        return ("done", "\n".join([f"{skill['summary']} (saved skill, {took:.1f} s, no model)", *notes])), ""

    def fits(self, step: dict) -> tuple[bool, str]:
        """The window a step was learned in must still be there; otherwise the screen changed."""
        window = step.get("window")
        if step["name"] != "invoke" or not window or not tools.screen.available():
            return True, ""
        app = guard.app_of("invoke", {}, guard.Facts(window=window))
        if step["args"].get("window") or app in guard.app_of("invoke", {}, guard.Facts(window=tools.screen.where()[0])):
            return True, ""
        return False, f"the window {window!r} is not in front"

    def repair(self, skill: dict, i: int, step: dict) -> tuple[dict, str, dict] | None:
        if step["name"] not in ("invoke", "browser"):
            return None
        found = browser.controls() if step["name"] == "browser" else tools.screen.controls(str(step["args"].get("window", "")))
        fixed = skills.repair(step, found)
        if fixed is None:
            return None
        field = "target" if step["name"] == "browser" else "name"
        note = f"The app changed: step {i + 1} now uses “{fixed['args'][field]}” instead of “{step['args'].get(field)}”. The skill is corrected."
        self.say("repair", note)
        return fixed, note, fixed


EARLY_FINISH = ("\nTo save a round trip: when the last steps of the goal are on a web page, end that same reply with browser read and "
                "finish, and give finish `expect`: exact words the page will show only if it worked, such as the new record's name. "
                "OCADE checks them and gives you the page back if they are missing.")


def _facts(seen: dict) -> guard.Facts:
    return guard.Facts(label=str(seen.get("label", "")), window=str(seen.get("window", "")), focused=str(seen.get("focused", "")),
                       app=str(seen.get("app") or (guard.site(seen["url"]) if seen.get("url") else "")), secret=bool(seen.get("secret")), posts=seen.get("posts", True) is not False)


ASK_TIMEOUT = 15 * 60


def ask_person(token: str, task_id: str, form: dict, log=print, wait=stop.sleep, clock=time.monotonic) -> dict:
    """Shows a form's fields in the side panel on ocade.in and waits for the person's answers. Fields for a password,
    code or card are taken out: those are typed on the device itself, never into a form that OCADE reads."""
    fields = [f for f in form.get("fields") or [] if not guard.secrets.is_secret_field(f"{f.get('name', '')} {f.get('label', '')}")]
    if form.get("fields") and not fields:
        return {"ok": False, "output": "OCADE never asks for passwords, codes or card numbers. Call hand_over for that field."}
    with approve.turn(task_id):
        return _answers(token, task_id, {**form, "fields": fields, "kind": "details"}, log, wait, clock)


def _answers(token: str, task_id: str, form: dict, log, wait, clock) -> dict:
    call("ask", {"task_id": task_id, "form": form}, token)
    call("report", {"task_id": task_id, "entry": {"action": "ask_person", "ok": True,
                                                  "note": "Waiting for your details: " + str(form.get("title", ""))[:80]}}, token)
    log("waiting for the person's answers")
    started = clock()
    while clock() - started < ASK_TIMEOUT:
        reply = call("answers", {"task_id": task_id}, token)
        if reply.get("answers"):
            return {"ok": True, "answers": guard.secrets.mask_all(reply["answers"])}
        if reply.get("status") not in (None, "running"):
            return {"ok": False, "output": "the task was stopped"}
        wait(1)
    return {"ok": False, "output": "no answer in 15 minutes; fill what you can and say what is missing"}


PHRASES = {
    "read_screen": "Looking at the screen", "screenshot": "Looking at the screen", "launch_app": "Opening {name}",
    "open_folder": "Opening {path}", "open_path": "Opening {path}", "click": "Clicking", "type_text": "Typing",
    "press_keys": "Pressing {keys}", "scroll": "Scrolling {direction}", "focus_window": "Switching to {title}",
    "create_spreadsheet": "Building {path}", "write_file": "Writing {path}", "read_file": "Reading {path}",
    "list_files": "Checking the workspace", "wait": "Waiting", "tap": "Tapping", "swipe": "Swiping {direction}",
    "press": "Pressing {key}", "open_app": "Opening {name}", "invoke": "Using {name}", "video_edit": "Editing video {output}",
    "browser": "Browsing in the background", "office": "Working in {app} in the background", "ask_pc": "Searching your files",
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


def _finish(token: str, task: dict, status: str, result: str, stats: dict | None = None) -> tuple[str, str]:
    """Tells ocade.in the outcome. Without internet it is kept and sent when the connection is back (see tray.py)."""
    result = guard.secrets.mask(result)
    body = {"task_id": task["id"], "status": status, "result": result, **({"stats": stats} if stats else {})}
    if token:
        try:
            call("report", body, token)
        except ApiError as error:
            if error.code == "network" or error.status >= 500:
                journal.keep_outcome(body)
    return status, result
