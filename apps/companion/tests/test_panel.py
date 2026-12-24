"""The Companion window's reading of the tray status, and its commands to the tray."""

from ocade_companion import panel


def test_status_lines_map_to_clear_states():
    assert panel.view("Connected - waiting for tasks")[:2] == ("ok", "Connected")
    assert panel.view("Working on 2 task(s): build a car in Blender") == ("busy", "Working", "build a car in Blender")
    assert panel.view("Connecting - finish in your browser")[:2] == ("wait", "Connecting")
    assert panel.view("Not connected")[:2] == ("off", "Not connected")
    assert panel.view("Disconnected from ocade.in")[0] == "off"
    assert panel.view("Paused")[1] == "Paused"
    assert panel.view("Last task done") == ("ok", "Connected", "Last task done")


def test_window_commands_reach_the_tray_once(monkeypatch, tmp_path):
    monkeypatch.setattr(panel, "config_dir", lambda: tmp_path)
    panel.send("connect")
    assert panel.take_command() == "connect"
    assert panel.take_command() == ""
