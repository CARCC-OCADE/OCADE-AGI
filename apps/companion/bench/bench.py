"""The speed test: 30 everyday web tasks, OCADE against a loop that looks at screenshots and uses the mouse.

    python bench.py [--rounds 5] [--baseline-rounds 1] [--model-seconds 1.5] [--out results.json]

Both sides do the same tasks on the same pages, and a task counts only when the server really has the result.
There is no AI model on this machine, so both plan from the same script: this measures the hands (reading, acting,
checking), not the brain. One call to a model is replaced by a fixed pause, the same for both sides, and the numbers
without any pause are given too. The baseline is generous: it sees perfectly (the script tells it where to click), waits only
until the picture stops changing, and never clicks wrong."""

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
def ocade(base: str, store, task: dict, think: float) -> tuple[bool, float]:
    """One reply opens and looks at the page, one reply fills and saves it, one checks and finishes: the real agent loop."""
    fc = lambda name, **args: {"functionCall": {"name": name, "args": args}}
    fields = [fc("browser", action="click" if kind == "click" else "fill", target=name, text=value) for kind, name, value in task["steps"]]
    replies = iter([[fc("browser", action="open", url=f"{base}/{task['page']}"), fc("browser", action="look")],
                    [*fields, fc("browser", action="click", target=task.get("press", "Save")), fc("browser", action="read")],
                    [fc("finish", summary="done")]])
    seen: list[str] = []

    def plan(_token, _task, contents):
        time.sleep(think)
        seen[:] = [json.dumps(contents[-1])]
        return {"role": "model", "parts": next(replies)}

    agent._plan = plan
    began = time.monotonic()
    status, _ = agent.work("", f"bench-{time.time_ns()}", f"Task {time.time_ns()}", log=lambda *_: None)
    return status == "done" and done(task, store, seen[0]), time.monotonic() - began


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

    def where(self, words: str) -> tuple[int, int]:
        spot = browser._element(self.tab, words, "const r = el.getBoundingClientRect(); return [r.x + r.width / 2 + screenX + (outerWidth - innerWidth) / 2, r.y + r.height / 2 + screenY + outerHeight - innerHeight];")
        return int(spot[0]), int(spot[1])

    def run(self, base: str, store, task: dict, think: float) -> tuple[bool, float]:
        began = time.monotonic()

        def step(act) -> None:
            self.look()
            time.sleep(think)  # one picture, one answer, one action
            act()

        def go() -> None:
            self.gui.hotkey("ctrl", "l")
            time.sleep(0.15)  # the address bar takes the keyboard a moment later; without this letters are lost
            self.gui.write(f"{base}/{task['page']}\n")

        step(go)
        self.tab.settle()
        while task["page"] not in self.tab.run("location.pathname") or self.tab.run("document.readyState") != "complete":
            if time.monotonic() - began > 15:
                return False, time.monotonic() - began
            time.sleep(0.02)
        for kind, name, value in task["steps"]:
            step(lambda name=name: self.gui.click(*self.where(name)))
            if kind == "choose":
                step(lambda value=value: self.gui.write(value + "\n"))
            elif kind == "fill":
                text = f"{value[8:10]}{value[5:7]}{value[:4]}" if name == "Delivery date" and self._day_first() else f"{value[5:7]}{value[8:10]}{value[:4]}" if name == "Delivery date" else value
                step(lambda text=text: self.gui.write(text))
        step(lambda: self.gui.click(*self.where(task.get("press", "Save"))))
        time.sleep(0.05)
        self.tab.settle()
        self.look()
        time.sleep(think)
        return done(task, store, self.tab.run("document.body.innerText")), time.monotonic() - began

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
            began = time.monotonic()
            ok, out = tools.run("browser", args)
            timed[name].append(time.monotonic() - began)
            assert ok, out
    steps = [{"name": "browser", "args": {"action": "open", "url": f"{base}/orders"}}] + [{"name": "browser", "args": {"action": "fill", "target": f, "text": v}} for f, v in (("Customer", "A"), ("Quantity", "2"))]
    steps += [{"name": "browser", "args": {"action": "open", "url": f"{base}/notes"}}] + [{"name": "browser", "args": {"action": "fill", "target": f, "text": v}} for f, v in (("Title", "T"), ("Text", "X"))]
    steps += [{"name": "write_file", "args": {"path": f"{n}.txt", "content": "x"}} for n in "abc"] + [{"name": "browser", "args": {"action": "read"}}]
    skill = skills.new("ten", steps)
    for _ in range(rounds):
        began = time.monotonic()
        outcome, hint = agent.Agent("", f"s{time.time_ns()}", "ten", log=lambda *_: None).play(skill, {})
        assert outcome and outcome[0] == "done", (outcome, hint)
        timed["saved skill of 10 steps"].append(time.monotonic() - began)
    return {name: spread(values) for name, values in timed.items()}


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
    # The person allowed the test site and answers every "save this form" with yes, on both sides at no cost.
    agent.approve.decide = lambda *_: "allow"
    agent.approve.preview = lambda _t, _i, steps, *_: list(range(len(steps)))
    base, store, server = serve()
    result: dict = {"tasks": len(tasks())}
    try:
        if a.part != "baseline":
            result["parts"] = small_numbers(base)
            times, good = [], 0
            for _ in range(a.rounds):
                store.reset()
                for task in tasks():
                    ok, took = ocade(base, store, task, 0)
                    good += ok
                    times.append(took)
            result["ocade"] = {**spread(times), "success": round(good / len(times), 4), "model calls per task": 3}
        if a.part != "ocade":
            eyes = Eyes(base)
            slow, right, calls = [], 0, []
            for _ in range(a.baseline_rounds):
                store.reset()
                for task in tasks():
                    ok, took = eyes.run(base, store, task, 0)
                    right += ok
                    slow.append(took)
                    calls.append(3 + sum(2 if kind != "click" else 1 for kind, *_ in task["steps"]))
            result["screenshot loop"] = {**spread(slow), "success": round(right / len(slow), 4), "model calls per task": statistics.median(calls)}
        if a.part == "all":
            hands = result["screenshot loop"]["median"] / result["ocade"]["median"]
            m = a.model_seconds
            whole = (result["screenshot loop"]["median"] + m * result["screenshot loop"]["model calls per task"]) / (result["ocade"]["median"] + 3 * m)
            result["times faster"] = {"hands only": round(hands, 1), f"with {m} s for each model call": round(whole, 1)}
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
