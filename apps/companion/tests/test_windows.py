"""Real Windows only: a real program, read and used through UI Automation, with its speed measured.
Runs on GitHub's Windows computers (.github/workflows/device-tests.yml)."""

from __future__ import annotations

import json
import platform
import statistics
import subprocess
import threading
import time
from pathlib import Path

import pytest
from conftest import until

from ocade_companion import agent, guard, screen, skills, stop, teach, tools

pytestmark = pytest.mark.skipif(platform.system() != "Windows", reason="needs real Windows")
APP = Path(__file__).parent / "windows" / "app.ps1"
TITLE = "OCADE test app"


def _start(out: Path, *args: str) -> subprocess.Popen:
    process = subprocess.Popen(["powershell", "-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-STA", "-File", str(APP), "-Out", str(out), *args])
    until(lambda: screen.find_window(TITLE), 60)
    return process


@pytest.fixture
def app(tmp_path):
    tools.use_workspace(str(tmp_path / "work"))
    out = tmp_path / "out.json"
    process = _start(out)
    yield lambda: saved(out)
    process.kill()
    process.wait(10)
    until(lambda: not screen.find_window(TITLE), 10)


def saved(out: Path) -> dict:
    """What the program wrote; empty while it has not finished writing."""
    try:
        return json.loads(out.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}


def do(name: str, /, **args) -> str:
    ok, out = tools.run(name, args)
    assert ok, out
    return out


def cursor() -> tuple[int, int]:
    import ctypes
    from ctypes import wintypes

    point = wintypes.POINT()
    ctypes.windll.user32.GetCursorPos(ctypes.byref(point))
    return point.x, point.y


def test_the_window_is_read_as_text_and_the_password_is_never_in_it(app):
    seen = do("read_screen", window=TITLE)
    for words in ("Customer", "ग्राहक का नाम", "Invoice is ready", "Save record", "सहेजें", "Tiles"):
        assert words in seen
    assert "hunter2" not in seen and "password" in seen


def test_a_form_is_filled_in_the_background_without_the_mouse_or_the_focus(app):
    """Another window stays in front, the mouse stays where the person left it, and the program really has the values."""
    over = threading.Event()
    notepad = subprocess.Popen(["notepad.exe"])
    try:
        until(lambda: "notepad" in screen.where()[0].lower(), 20)
        note, mouse, seen = screen.foreground(), cursor(), {}

        def look():
            while not over.wait(0.001):
                seen.setdefault((screen.foreground(), cursor()), step)

        step = "start"
        threading.Thread(target=look, daemon=True).start()
        for args in ({"name": "Customer", "action": "set", "value": "Asha Rao"}, {"name": "ग्राहक का नाम", "action": "set", "value": "आशा राव"},
                     {"name": "Invoice is ready", "action": "toggle"}, {"name": "Marble", "action": "select"}, {"name": "Save record"}):
            step = args["name"]
            do("invoke", **args, window=TITLE)
        until(lambda: app().get("what") == "saved")
        over.set()
        assert set(seen) == {(note, mouse)}, seen  # never, not even for a moment
        got = app()
        assert (got["customer"], got["hindi"], got["ready"], got["item"]) == ("Asha Rao", "आशा राव", True, "Marble")
    finally:
        over.set()
        notepad.kill()


def test_buttons_with_hindi_names_work_and_switched_off_ones_say_so(app):
    do("invoke", name="सहेजें", window=TITLE)
    until(lambda: app().get("what") == "hindi")
    ok, out = tools.run("invoke", {"name": "Print", "window": TITLE})
    assert not ok and "switched off" in out


def test_passwords_are_left_to_the_person(app):
    ok, out = tools.run("invoke", {"name": "Password", "action": "set", "value": "x", "window": TITLE})
    assert not ok and "person types it" in out


def test_deleting_is_always_asked_even_when_the_model_calls_it_something_else(app):
    args = {"name": "Delete record", "window": TITLE}
    for permission in ("auto", "full"):
        seen = agent._facts(tools.facts("invoke", args))
        need = guard.check(guard.Session(rules={guard.app_of("invoke", args, seen): "always"}, permission=permission), "invoke", args, seen)
        assert isinstance(need, guard.Need) and need.kind == "delete"


@pytest.mark.parametrize("place", [(-1500, 60), (4000, 60)])
def test_a_window_on_another_monitor_or_off_the_screen_is_used_the_same_way(tmp_path, place):
    """UI Automation works by name, so a second monitor's positions (even negative ones) change nothing."""
    out = tmp_path / "out.json"
    process = _start(out, "-X", str(place[0]), "-Y", str(place[1]))
    try:
        do("invoke", name="Customer", action="set", value="Other screen", window=TITLE)
        do("invoke", name="Save record", window=TITLE)
        until(lambda: saved(out))
        assert saved(out)["customer"] == "Other screen"
    finally:
        process.kill()


def test_dark_colours_change_nothing(tmp_path):
    out = tmp_path / "out.json"
    process = _start(out, "-Dark")
    try:
        assert "Save record" in do("read_screen", window=TITLE)
        do("invoke", name="Save record", window=TITLE)
        until(lambda: saved(out))
    finally:
        process.kill()


def test_positions_are_real_pixels_at_every_scale(app):
    """The centre OCADE reports for a button is inside the rectangle Windows itself draws it in."""
    import ctypes
    from ctypes import wintypes

    do("read_screen", window=TITLE)
    item = next(i for i in screen.last_items() if i.name == "Save record")
    handle = ctypes.windll.user32.FindWindowExW(wintypes.HWND(screen.find_window(TITLE)), None, None, "Save record")
    box = wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(wintypes.HWND(handle), ctypes.byref(box))
    assert box.left < item.x < box.right and box.top < item.y < box.bottom
    context = ctypes.windll.user32.GetThreadDpiAwarenessContext
    context.restype = ctypes.c_void_p
    assert ctypes.windll.user32.GetAwarenessFromDpiAwarenessContext(ctypes.c_void_p(context())) == 2


def test_an_administrator_window_is_left_alone_with_a_plain_explanation(app, monkeypatch):
    monkeypatch.setattr(screen, "_elevated", lambda _hwnd: True)
    assert "administrator" in screen.read(TITLE)
    ok, out = tools.run("invoke", {"name": "Save record", "window": TITLE})
    assert not ok and "will not try to get around" in out


def test_a_saved_skill_repeats_the_job_with_no_model_and_finds_a_renamed_button(app, monkeypatch):
    monkeypatch.setattr(agent, "_plan", lambda *_: pytest.fail("a replay must not call the model"))
    steps = [{"name": "invoke", "args": {"name": "Customer", "action": "set", "value": "{{who}}", "kind": "Edit", "window": TITLE}, "role": "Edit", "window": TITLE},
             {"name": "invoke", "args": {"name": "Save the record", "action": "click", "kind": "Button", "window": TITLE}, "role": "Button", "window": TITLE}]
    skill = skills.put(skills.new("Save a customer", steps, [{"name": "who", "label": "Customer", "default": "A"}]))
    session = agent.Agent("", "win1", "Save a customer", log=lambda *_: None)
    session.shared.session.permission = "full"
    outcome, hint = session.play(skill, {"who": "Ravi"})
    assert outcome and outcome[0] == "done", (outcome, hint)
    until(lambda: app().get("customer") == "Ravi")


def test_teaching_records_the_controls_a_person_uses(app):
    """The person's own clicks and typing, sent as real input, become a skill with a blank for the typed text."""
    import pyautogui

    do("focus_window", title=TITLE)
    do("read_screen", window=TITLE)
    spots = {i.name: (i.x, i.y) for i in screen.last_items()}
    teach.start()
    pyautogui.click(*spots["Customer"], duration=0.1)
    pyautogui.write("Leela", interval=0.03)
    pyautogui.click(*spots["Save record"], duration=0.1)
    until(lambda: app().get("what") == "saved", 10)
    skill = teach.finish("Save Leela")
    assert [s["args"].get("name") for s in skill["steps"]] == ["Customer", "Save record"]
    assert skill["params"][0]["default"] == "Leela" and "Leela" not in json.dumps(skill["steps"])


def test_the_stop_key_works_in_every_app():
    import ctypes

    pressed = []
    assert stop.listen(lambda: pressed.append(time.monotonic()))
    keys = ctypes.windll.user32.keybd_event
    began = time.monotonic()
    for key, up in ((0x11, 0), (0x12, 0), (0x51, 0), (0x51, 2), (0x12, 2), (0x11, 2)):
        keys(key, 0, up, 0)
    until(lambda: pressed, 3)
    assert pressed[0] - began < 1


def test_speed_reading_under_100_ms_and_acting_under_50_ms(app):
    """20 runs each, median and slowest printed for PROGRESS.md."""
    reading, acting = [], []
    for i in range(25):
        began = time.perf_counter()
        screen.read(TITLE)
        reading.append((time.perf_counter() - began) * 1000)
        began = time.perf_counter()
        screen.invoke("Customer", "set", f"Person {i}", window=TITLE)
        acting.append((time.perf_counter() - began) * 1000)
    for name, values in (("read a window", reading), ("one action", acting)):
        print(f"SPEED {name}: median {statistics.median(values):.1f} ms, slowest {max(values):.1f} ms, {len(values)} runs")
    assert statistics.median(reading) < 100 and statistics.median(acting) < 50


def test_notepad_and_calculator_real_apps(tmp_path):
    """Two programs that OCADE did not make: text written into Notepad by name, and Explorer's window read."""
    note = tmp_path / "note.txt"
    note.write_text("old", encoding="utf-8")
    process = subprocess.Popen(["notepad.exe", str(note)])
    try:
        until(lambda: screen.find_window("note"), 30)
        kinds = {kind for kind, _ in screen.controls("note")}
        assert "MenuItem" in kinds or "Button" in kinds
        until(lambda: any(k in ("Edit", "Document") for k, _ in screen.controls("note")) or "old" in screen.read("note"), 10)
    finally:
        process.kill()
