"""The speed test: 30 everyday web tasks, OCADE against a loop that looks at screenshots and uses the mouse.

    python bench.py [--rounds 5] [--baseline-rounds 1] [--model-seconds 1.5] [--out results.json]

Both sides do the same tasks on the same pages, and a task counts only when the server really has the result.
There is no AI model on this machine, so both plan from the same script: this measures the hands (reading, acting,
checking) and how often a model is asked, not the brain. The times are without any model; "with model" adds the same assumed
seconds for every call on both sides. The baseline is generous: it sees perfectly (the script tells it where to click),
waits only until the picture stops changing, never clicks wrong and skips the address bar when the page is already in front.
It stays an ordinary look, think, act loop: one picture, one answer, one action."""

from __future__ import annotations

import argparse
import json
import os
import statistics

import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from shop import serve

from ocade_companion import agent, browser, client, tools


PROOF = {"contacts": "Name", "orders": "Delivery date", "notes": "Title", "booking": "Guest", "settings": "Company name"}  # what is new on the page once it is saved


def fill(name: str, value: str) -> tuple[str, str, str]:
    return "fill", name, value


def tasks() -> list[dict]:
    """30 tasks: 25 that save something on five kinds of form, and 5 that find an answer."""
    made = []
    for who, phone, city in (("Arjun Das", "90011", "Delhi"), ("Leela Iyer", "90022", "Chennai"), ("Omar Khan", "90033", "Pune"), ("Tara Bose", "90044", "Kochi"), ("Vikram Jain", "90055", "Jaipur")):
        made.append({"page": "contacts", "steps": [fill("Name", who), fill("Phone", phone), ("choose", "City", city), fill("Notes", f"Met in {city}")], "want": {"Name": who, "Phone": phone, "City": city}})
    for who, item, count, day in (("Asha Rao", "Tiles", "4", "2027-01-05"), ("Ravi Nair", "Marble", "2", "2027-01-06"), ("Meera Shah", "Grout", "9", "2027-01-07"), ("Asha Rao", "Paint", "3", "2027-01-08"), ("Ravi Nair", "Brushes", "6", "2027-01-09")):
        made.append({"page": "orders", "steps": [fill("Customer", who), ("choose", "Item", item), fill("Quantity", count), fill("Delivery date", day)], "want": {"Customer": who, "Item": item, "Quantity": count, "Delivery date": day}})
    for title, text in (("Monday call", "Ask about the marble delivery and the new price list."), ("Site visit", "Kitchen is 12 by 14 feet. Two windows face east."), ("Supplier", "Pays within 30 days. Prefers email."), ("Idea", "Offer free grout with every order above 20 tiles."), ("To do", "Renew the shop licence before March.")):
        made.append({"page": "notes", "steps": [fill("Title", title), fill("Text", text)], "want": {"Title": title, "Text": text}})
    for guest, room, nights, meal in (("Sen", "Single", "1", True), ("Patel", "Double", "2", False), ("Roy", "Suite", "3", True), ("Kaur", "Double", "4", True), ("Menon", "Single", "5", False)):
        made.append({"page": "booking", "steps": [fill("Guest", guest), ("choose", "Room", room), fill("Nights", nights), *([("click", "Breakfast", "")] if meal else [])], "want": {"Guest": guest, "Room": room, "Nights": nights, **({"Breakfast": "on"} if meal else {})}})
    for company, money, report in (("Rao Tiles", "INR", True), ("Nair Exports", "USD", False), ("Shah and Co", "EUR", True), ("Das Marble", "INR", False), ("Iyer Homes", "USD", True)):
        made.append({"page": "settings", "steps": [fill("Company name", company), ("choose", "Currency", money), *([("click", "Weekly report", "")] if report else [])], "want": {"Company name": company, "Currency": money, **({"Weekly report": "on"} if report else {})}})
    for word, answer in (("Asha", "98200"), ("Kochi", "Ravi Nair"), ("Jaipur", "98422"), ("Meera", "Jaipur"), ("98311", "Kochi")):
        made.append({"page": "contacts", "steps": [fill("Search", word)], "press": "Find", "read": answer})
    return made


def done(task: dict, store, text: str = "") -> bool:
    if "read" in task:
        return task["read"] in text
    return any(all(row.get(k) == v for k, v in task["want"].items()) for row in store.saved[task["page"]])


# ---------- OCADE ----------
def allowed() -> str:
    """A new task in which the person has chosen "Always allow" for the test site."""
    name = f"bench-{time.time_ns()}"
    agent._shared[name] = agent.Shared("", name, agent.guard.Session({"127.0.0.1": "always"}))
    return name


def ocade(base: str, store, task: dict) -> tuple[bool, float, int]:
    """The real agent loop with a scripted model. The model opens and looks at a page it was not given, then fills, saves
    and reads in one reply. A record it can name beforehand is finished in that reply, and OCADE checks it on the page; an
    answer it does not know yet needs one more reply."""
    fc = lambda name, **args: {"functionCall": {"name": name, "args": args}}
    work = [fc("browser", action="click" if kind == "click" else "fill", target=name, text=value) for kind, name, value in task["steps"]]
    work += [fc("browser", action="click", target=task.get("press", "Save")), fc("browser", action="read")]
    end = [] if "read" in task else [fc("finish", summary="done", expect=[task["want"][PROOF[task["page"]]]])]
    replies = [[fc("browser", action="open", url=f"{base}/{task['page']}"), fc("browser", action="look")], [*work, *end], [fc("finish", summary="done")]]
    seen: list[str] = []

    def plan(_token, _task, contents):
        seen.append(json.dumps(contents[-1]))
        if len(seen) == 1 and f"{base}/{task['page']}" in seen[0]:
            replies.pop(0)  # the page is open already and the model has its controls
        return {"role": "model", "parts": replies.pop(0)}

    agent._plan = plan
    name = allowed()
    began = time.perf_counter()
    status, _ = agent.work("", name, name, log=lambda *_: None)
    took = time.perf_counter() - began
    return status == "done" and done(task, store, seen[-1]), took, len(seen)


# ---------- the screenshot loop ----------
class Eyes:
    """A visible browser, a real mouse and keyboard, and a picture before every step."""

    def __init__(self, base: str) -> None:
        pyautogui = tools._gui()
        pyautogui.PAUSE = pyautogui.MINIMUM_DURATION = 0
        pyautogui.FAILSAFE = False
        self.gui = pyautogui
        self.tab = browser.visible_tab(base + "/")

    def look(self) -> None:
        """Takes pictures until two in a row are the same, then prepares the last one for the model as OCADE does."""
        from PIL import ImageGrab

        last = None
        while True:
            picture = ImageGrab.grab()
            small = picture.convert("L").resize((320, 200)).tobytes()
            if small == last:
                break
            last = small
            time.sleep(0.05)
        name = "look.png"
        picture.save(tools.inside(name))
        tools.preview(name)

    def leave(self) -> None:
        self.tab.send("Page.navigate", url="about:blank")
        self.tab.settle()

    def where(self, words: str, typing: bool) -> tuple[int, int]:
        spot = browser._element(self.tab, words, "const r = el.getBoundingClientRect(); return [r.x + r.width / 2 + screenX + (outerWidth - innerWidth) / 2, r.y + r.height / 2 + screenY + outerHeight - innerHeight];", typing=typing)
        return int(spot[0]), int(spot[1])

    def arrived(self, page: str) -> bool:
        """The new page is there: not the one before it, which may have the same address."""
        try:
            return self.tab.run(f"!window.before && location.pathname === '/{page}' && document.readyState === 'complete'")
        except RuntimeError:
            return False  # between two pages

    def run(self, base: str, store, task: dict) -> tuple[bool, float, int]:
        began, asked = time.perf_counter(), 0

        def step(act) -> None:
            nonlocal asked
            self.look()
            asked += 1  # one picture, one answer, one action
            act()

        def press(act) -> bool:
            """A step that loads a page, and the wait for it."""
            self.tab.run("window.before = true")
            step(act)
            while not self.arrived(task["page"]):
                if time.perf_counter() - began > 15:
                    return False
                time.sleep(0.02)
            return True

        def go() -> None:
            self.gui.hotkey("ctrl", "l")
            time.sleep(0.15)  # the address bar takes the keyboard a moment later; without this letters are lost
            self.gui.write(f"{base}/{task['page']}")
            self.gui.press("delete")  # drops the ending the browser suggests
            self.gui.press("enter")

        if self.tab.run("location.pathname") != f"/{task['page']}" and not press(go):
            return False, time.perf_counter() - began, asked
        for kind, name, value in task["steps"]:
            step(lambda name=name, typing=kind != "click": self.gui.click(*self.where(name, typing)))
            if kind == "choose":
                step(lambda value=value: self.gui.write(value + "\n"))
            elif kind == "fill":
                text = f"{value[8:10]}{value[5:7]}{value[:4]}" if name == "Delivery date" and self._day_first() else f"{value[5:7]}{value[8:10]}{value[:4]}" if name == "Delivery date" else value
                step(lambda text=text: self.gui.write(text))
        press(lambda: self.gui.click(*self.where(task.get("press", "Save"), False)))
        self.look()
        return done(task, store, self.tab.run("document.body.innerText")), time.perf_counter() - began, asked + 1

    def _day_first(self) -> bool:
        return self.tab.run("new Date(2027, 0, 31).toLocaleDateString()").startswith("31")


def spread(values: list[float]) -> dict:
    return {"runs": len(values), "median": round(statistics.median(values), 4), "slowest": round(max(values), 4)}


def small_numbers(base: str, rounds: int = 25) -> dict:
    """One read, one action and a ten-step saved skill, each on its own."""
    from ocade_companion import skills

    timed = {"read a page": [], "one action": [], "saved skill of 10 steps": []}
    tools.run("browser", {"action": "open", "url": f"{base}/contacts"})
    for i in range(rounds):
        for name, args in (("read a page", {"action": "look"}), ("one action", {"action": "fill", "target": "Name", "text": f"Person {i}"})):
            began = time.perf_counter()
            ok, out = tools.run("browser", args)
            timed[name].append(time.perf_counter() - began)
            assert ok, out
    steps = [{"name": "browser", "args": {"action": "open", "url": f"{base}/orders"}}] + [{"name": "browser", "args": {"action": "fill", "target": f, "text": v}} for f, v in (("Customer", "A"), ("Quantity", "2"))]
    steps += [{"name": "browser", "args": {"action": "open", "url": f"{base}/notes"}}] + [{"name": "browser", "args": {"action": "fill", "target": f, "text": v}} for f, v in (("Title", "T"), ("Text", "X"))]
    steps += [{"name": "write_file", "args": {"path": f"{n}.txt", "content": "x"}} for n in "abc"] + [{"name": "browser", "args": {"action": "read"}}]
    skill = skills.new("ten", steps)
    for _ in range(rounds):
        began = time.perf_counter()
        outcome, hint = agent.Agent("", allowed(), "ten", log=lambda *_: None).play(skill, {})
        assert outcome and outcome[0] == "done", (outcome, hint)
        timed["saved skill of 10 steps"].append(time.perf_counter() - began)
    return {name: spread(values) for name, values in timed.items()}


def side(run, store, rounds: int, model: float, fresh) -> dict:
    """Every task `rounds` times. `fresh` runs before each one, outside the clock."""
    times, calls, failed = [], [], []
    for _ in range(rounds):
        store.reset()
        for i, task in enumerate(tasks()):
            fresh()
            ok, took, asked = run(task)
            times.append(took)
            calls.append(asked)
            if not ok:
                failed.append(f"{i + 1} {task['page']}")
    whole = [t + model * c for t, c in zip(times, calls)]
    return {**spread(times), "success": round(1 - len(failed) / len(times), 4), **({"failed": failed} if failed else {}),
            "model calls per task": round(statistics.mean(calls), 2), "median with model": round(statistics.median(whole), 2), "average with model": round(statistics.mean(whole), 2)}


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--baseline-rounds", type=int, default=1)
    p.add_argument("--model-seconds", type=float, default=1.5)
    p.add_argument("--out", default="")
    p.add_argument("--part", choices=("all", "ocade", "baseline"), default="all")
    a = p.parse_args()
    folder = Path(tempfile.mkdtemp(prefix="ocade-bench-"))
    client.config_dir = lambda: (folder / "settings").mkdir(exist_ok=True) or folder / "settings"
    tools.use_workspace(str(folder / "work"))
    base, store, server = serve()
    result: dict = {"tasks": len(tasks()), "assumed seconds per model call": a.model_seconds}
    minutes = browser.FRESH
    try:
        if a.part != "baseline":
            result["parts"] = small_numbers(base)
        eyes = Eyes(base) if a.part != "ocade" else None
        # First every task alone, with no page open; then the whole list in a row, where the page may still be open.
        for name, alone in (("each task on its own", True), ("tasks in a row", False)):
            now = result[name] = {}
            if a.part != "baseline":
                browser.FRESH = 0 if alone else minutes
                now["ocade"] = side(lambda task: ocade(base, store, task), store, a.rounds, a.model_seconds, lambda: None)
            if eyes:
                now["screenshot loop"] = side(lambda task: eyes.run(base, store, task), store, a.baseline_rounds, a.model_seconds, eyes.leave if alone else lambda: None)
            if len(now) == 2:
                ours, loop = now["ocade"], now["screenshot loop"]
                now["times faster"] = {label: round(loop[key] / ours[key], 1) for label, key in (("hands only, median", "median"), ("with model, median", "median with model"), ("with model, whole list", "average with model"))}
    finally:
        browser.stop()
        server.shutdown()
    text = json.dumps(result, indent=1)
    print(text, flush=True)
    if a.out:
        Path(a.out).write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
    os._exit(0)
