"""Fast control: video edits through FFmpeg and control actions by name, without the mouse."""

from __future__ import annotations

import shutil
import subprocess

import pytest

from ocade_companion import screen, tools, video

needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg is not installed")


@pytest.fixture
def workspace(tmp_path):
    tools.use_workspace(str(tmp_path))
    yield tmp_path
    tools._chosen.clear()


def _clip(path, seconds=2):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size=160x120:rate=10:duration={seconds}",
                    "-f", "lavfi", "-i", f"sine=duration={seconds}", "-shortest", "-c:v", "libx264", "-c:a", "aac", str(path)], check=True)


def _duration(path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True, check=True).stdout
    return float(out)


@needs_ffmpeg
def test_trim_join_and_speed_make_real_videos(workspace):
    _clip(workspace / "a.mp4", 3)
    _clip(workspace / "b.mp4", 2)
    assert tools.run("video_edit", {"operation": "trim", "input": "a.mp4", "output": "cut.mp4", "start": "0.5", "end": "2"})[0]
    assert abs(_duration(workspace / "cut.mp4") - 1.5) < 0.3
    ok, out = tools.run("video_edit", {"operation": "concat", "inputs": ["a.mp4", "b.mp4"], "output": "joined.mp4"})
    assert ok, out
    assert abs(_duration(workspace / "joined.mp4") - 5) < 0.4
    assert not list(workspace.glob("*.parts.txt"))
    assert tools.run("video_edit", {"operation": "speed", "input": "b.mp4", "output": "fast.mp4", "factor": 2})[0]
    assert abs(_duration(workspace / "fast.mp4") - 1) < 0.3
    assert tools.run("video_edit", {"operation": "thumbnail", "input": "a.mp4", "output": "thumb.jpg", "start": "1"})[0]
    assert (workspace / "thumb.jpg").stat().st_size > 0


def test_video_edit_refuses_bad_input(workspace):
    assert tools.run("video_edit", {"operation": "explode", "input": "a.mp4", "output": "x.mp4"})[1].startswith("ValueError")
    assert "outside the OCADE workspace" in tools.run("video_edit", {"operation": "mute", "input": "../x.mp4", "output": "y.mp4"})[1]
    (workspace / "a.mp4").write_bytes(b"")
    assert "ValueError" in tools.run("video_edit", {"operation": "trim", "input": "a.mp4", "output": "y.mp4", "start": "5", "end": "2"})[1]
    assert "ValueError" in tools.run("video_edit", {"operation": "trim", "input": "a.mp4", "output": "y.mp4", "start": "1;rm"})[1]


def test_video_edits_are_off_screen():
    """Several workers can edit video at once: video_edit and invoke never take the mouse and keyboard."""
    assert {"video_edit", "invoke"}.isdisjoint(tools.SCREEN)


class _Control:
    def __init__(self, kind, name):
        self.ControlTypeName, self.Name = kind + "Control", name


def test_invoke_matches_names_exactly_first(monkeypatch):
    controls = [_Control("Button", "Save as"), _Control("Edit", "Save"), _Control("Button", "Save")]
    monkeypatch.setattr(screen, "_walk", lambda window: [(c, 0) for c in controls])
    assert screen._match(None, "save", "") is controls[1]
    assert screen._match(None, "SAVE", "button") is controls[2]
    assert screen._match(None, "save a", "") is controls[0]
    assert screen._match(None, "export", "") is None


def test_invoke_explains_itself_off_windows(monkeypatch):
    monkeypatch.setattr(screen, "available", lambda: False)
    ok, out = tools.run("invoke", {"name": "Save"})
    assert not ok and "Windows UI Automation" in out
    assert video.seconds("00:01:05.5") == 65.5
