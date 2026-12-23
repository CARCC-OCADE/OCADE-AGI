"""Blender and Shotcut in the background: no window, no mouse, just their own command-line renderers.

blender runs a Python script from the workspace in Blender with no interface (`blender -b -P`), so an agent
can build a 3D scene and render frames or a video. shotcut renders a Shotcut / MLT project from the workspace
with MLT's `melt`, the engine inside Shotcut, so an edit (cuts, crossfades, titles, music) becomes an MP4.
Both run inside the OCADE workspace folder; the script and project are files the agent wrote there."""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
from pathlib import Path

from .tools import inside, workspace

TIMEOUT = 3600
APPS = ("blender", "shotcut")


def _program(app: str) -> str:
    names = {"blender": ("blender",), "shotcut": ("melt", "melt-7", "melt7")}[app]
    system = platform.system()
    for name in names:
        found = shutil.which(name)
        # On Windows another program (a setup-file tool) is called melt too; Shotcut's own lies beside shotcut.exe.
        if found and (system != "Windows" or app != "shotcut" or Path(found).with_name("shotcut.exe").is_file()):
            return found
    if system == "Windows":
        roots = [Path(os.environ.get(k, "")) for k in ("PROGRAMFILES", "LOCALAPPDATA") if os.environ.get(k)]
        if app == "blender":
            candidates = [p for root in roots for p in sorted((root / "Blender Foundation").glob("Blender*/blender.exe"))]
        else:
            candidates = [root / "Shotcut" / "melt.exe" for root in roots]
    elif system == "Darwin":
        candidates = [Path("/Applications/Blender.app/Contents/MacOS/Blender")] if app == "blender" else [
            Path("/Applications/Shotcut.app/Contents/MacOS/melt")]
    else:
        candidates = []
    for path in reversed(candidates):  # the newest Blender folder sorts last
        if path.is_file():
            return str(path)
    raise FileNotFoundError(f"{app} is not installed on this computer")


def _run(command: list[str]) -> subprocess.CompletedProcess:
    result = subprocess.run(command, cwd=workspace(), capture_output=True, text=True, timeout=TIMEOUT, check=False)
    if result.returncode != 0:
        tail = (result.stderr or result.stdout).strip().splitlines()[-6:]
        raise RuntimeError(f"{Path(command[0]).name} failed: " + " | ".join(tail)[:600])
    return result


def render(app: str, project: str, output: str = "", args: list | None = None) -> str:
    """blender: run the workspace Python script `project` in Blender with no window; `args` reach the script
    after `--` (sys.argv). shotcut: render the workspace .mlt project to `output` (an .mp4) with Shotcut's engine."""
    if app not in APPS:
        raise ValueError(f"app must be one of {', '.join(APPS)}")
    source = inside(project)
    if not source.is_file():
        raise FileNotFoundError(f"no {project} in the workspace; write it first")
    if app == "blender":
        extra = [str(a) for a in (args or [])]
        _run([_program("blender"), "-b", "--factory-startup", "--python-exit-code", "1", "-P", str(source), "--", *extra])
        made = inside(output) if output else None
        if made is not None and not made.exists():
            raise RuntimeError(f"Blender ran but did not write {output}")
        return f"Blender ran {source.name}" + (f" and wrote {made.name} ({made.stat().st_size} bytes)" if made else "")
    if not output:
        raise ValueError("shotcut needs output, the .mp4 to write")
    target = inside(output if output.lower().endswith((".mp4", ".mov", ".mkv")) else output + ".mp4")
    _run([_program("shotcut"), "-quiet", str(source), "-consumer", f"avformat:{target}", "vcodec=libx264", "crf=18",
          "preset=medium", "pix_fmt=yuv420p", "acodec=aac", "ab=192k", "movflags=+faststart"])
    if not target.exists() or target.stat().st_size == 0:
        raise RuntimeError("Shotcut's renderer wrote no video")
    return f"rendered {target.name} ({target.stat().st_size} bytes)"
