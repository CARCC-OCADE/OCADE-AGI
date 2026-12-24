"""Blender and Shotcut's engine run in the background on scripts and projects the agent wrote."""

from __future__ import annotations

import shutil
import subprocess

import pytest

from ocade_companion import render, tools


@pytest.fixture(autouse=True)
def _workspace(tmp_path, monkeypatch):
    monkeypatch.setattr(tools, "_chosen", [tmp_path])
    return tmp_path


@pytest.mark.skipif(not shutil.which("blender"), reason="Blender is not installed")
def test_blender_runs_the_agents_script_without_a_window(_workspace):
    tools.write_file("frame.py", "import bpy, sys\n"
                     "out = sys.argv[sys.argv.index('--') + 1]\n"
                     "scene = bpy.context.scene\n"
                     "scene.render.engine = 'CYCLES'; scene.cycles.samples = 1; scene.cycles.use_denoising = False\n"
                     "scene.render.resolution_x, scene.render.resolution_y = 64, 36\n"
                     "scene.render.filepath = out\n"
                     "bpy.ops.render.render(write_still=True)\n")
    ok, out = tools.run("render", {"app": "blender", "project": "frame.py", "output": "frame.png",
                                   "args": [str(_workspace / "frame.png")]})
    assert ok, out
    assert "wrote frame.png" in out and (_workspace / "frame.png").stat().st_size > 0


def _has(app):
    try:
        return bool(render._program(app))
    except FileNotFoundError:
        return False


@pytest.mark.skipif(not _has("shotcut"), reason="Shotcut's engine (melt) is not installed")
def test_shotcut_renders_the_agents_edit(_workspace):
    tools.write_file("edit.mlt", """<?xml version="1.0"?>
<mlt><profile width="320" height="180" frame_rate_num="24" frame_rate_den="1" progressive="1"
 sample_aspect_num="1" sample_aspect_den="1" display_aspect_num="16" display_aspect_den="9" colorspace="709"/>
<producer id="a" in="0" out="23"><property name="resource">#c0102a</property><property name="mlt_service">color</property></producer>
<producer id="b" in="0" out="23"><property name="resource">#101820</property><property name="mlt_service">color</property></producer>
<playlist id="v"><entry producer="a"/><entry producer="b"/></playlist></mlt>""")
    ok, out = tools.run("render", {"app": "shotcut", "project": "edit.mlt", "output": "ad"})
    assert ok, out
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                            str(_workspace / "ad.mp4")], capture_output=True, text=True, check=True)
    assert 1.9 < float(probe.stdout) < 2.2


def test_render_explains_mistakes(monkeypatch):
    assert "app must be one of" in tools.run("render", {"app": "maya", "project": "x"})[1]
    assert "write it first" in tools.run("render", {"app": "blender", "project": "missing.py"})[1]
    assert "outside the OCADE workspace" in tools.run("render", {"app": "blender", "project": "../x.py"})[1]
    tools.write_file("x.mlt", "<mlt/>")
    monkeypatch.setattr(render.shutil, "which", lambda name: None)
    monkeypatch.setattr(render.platform, "system", lambda: "Linux")
    assert "shotcut is not installed" in tools.run("render", {"app": "shotcut", "project": "x.mlt", "output": "o"})[1]
