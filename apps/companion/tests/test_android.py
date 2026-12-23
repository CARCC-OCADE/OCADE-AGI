"""The Android tools against a stand-in adb that records the commands it was given."""

from __future__ import annotations

import subprocess

import shlex

from ocade_companion.android import ADB, tools_for

DUMP = """UI hierchary dumped to: /dev/tty<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node class="android.widget.FrameLayout" bounds="[0,0][1080,2400]" text="" content-desc="">
<node class="android.widget.TextView" text="Wi-Fi" clickable="true" bounds="[0,300][1080,420]" />
<node class="android.widget.EditText" text="" content-desc="Search settings" focusable="true" focused="true" bounds="[40,100][1040,200]" />
<node class="android.widget.LinearLayout" clickable="true" bounds="[0,0][0,0]" />
</node></hierarchy>"""


def fake_adb(outputs=None):
    calls = []

    def run(command, **_):
        said = command[command.index("SERIAL") + 2:]  # after `shell` or `exec-out`
        calls.append(said)
        out = (outputs or {}).get(said[0], "")
        return subprocess.CompletedProcess(command, 0, out, "")

    return ADB("SERIAL", adb="adb", run=run), calls


def test_read_screen_lists_elements_and_tap_uses_their_centre():
    adb, calls = fake_adb({"uiautomator": DUMP})
    run = tools_for(adb)
    ok, screen = run("read_screen", {})
    assert ok
    assert screen.splitlines() == ["[0] TextView 'Wi-Fi' @(540,360)", "[1] EditText 'Search settings' (focused) @(540,150)"]
    assert run("tap", {"index": 0.0}) == (True, "tapped (540,360)")
    assert calls[-1] == ["input", "tap", "540", "360"]


def test_type_text_escapes_spaces_and_shell_characters():
    adb, calls = fake_adb()
    assert tools_for(adb)("type_text", {"text": "it's a test & more"})[0]
    assert calls[-1] == ["input", "text", "'it'\"'\"'s%sa%stest%s&%smore'"]
    adb.type_text("hi\nrm -r /sdcard")  # a new line would start a second command on the phone
    assert shlex.split(calls[-1][2]) == ["hi\nrm%s-r%s/sdcard"]


def test_open_app_picks_the_closest_package():
    adb, calls = fake_adb({"pm": "package:com.android.chrome\npackage:com.android.chrome.beta\npackage:com.x\n"})
    assert tools_for(adb)("open_app", {"name": "Chrome"}) == (True, "opened com.android.chrome")
    assert calls[-1][:3] == ["monkey", "-p", "com.android.chrome"]


def test_failures_are_reported_to_the_planner():
    adb, _ = fake_adb()
    assert tools_for(adb)("tap", {"index": 9})[0] is False
    assert tools_for(adb)("open_app", {"name": "nothing"})[0] is False
    assert tools_for(adb)("fly", {}) == (False, "unknown tool fly")
