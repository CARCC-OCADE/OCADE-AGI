"""Video editing through FFmpeg: no timeline clicking, so an edit takes as long as the encode and several
agents can cut different clips at the same time. Every path stays inside the OCADE workspace."""

from __future__ import annotations

import shutil
import subprocess
from collections.abc import Callable

from . import tools

TIMEOUT = 1800


def _ffmpeg() -> str:
    found = shutil.which("ffmpeg")
    if not found:
        raise FileNotFoundError("FFmpeg is not installed; install it (winget install ffmpeg) or edit in an app")
    return found


def _time(value) -> str:
    text = str(value).strip()
    if not text or any(c not in "0123456789:." for c in text):
        raise ValueError(f"time {value!r} must look like 12.5 or 00:01:05")
    return text


def _trim(source: str, start="0", end="", **_) -> list[str]:
    length = seconds(_time(end)) - seconds(_time(start)) if end else 0
    if end and length <= 0:
        raise ValueError("end must come after start")
    return ["-ss", _time(start), "-i", source, *(["-t", f"{length:.3f}"] if end else []), "-c:v", "libx264", "-c:a", "aac"]


def seconds(value) -> float:
    """Seconds from 12.5 or hh:mm:ss.s."""
    total = 0.0
    for part in str(value).split(":"):
        total = total * 60 + float(part)
    return total


def _speed(source: str, factor=1.0, **_) -> list[str]:
    factor = float(factor)
    if not 0.25 <= factor <= 4:
        raise ValueError("speed must be between 0.25 and 4")
    audio = f"atempo=0.5,atempo={factor / 0.5:.4f}" if factor < 0.5 else f"atempo={factor:.4f}"  # one atempo spans 0.5-100
    return ["-i", source, "-filter:v", f"setpts=PTS/{factor}", "-filter:a", audio]


def _mute(source: str, **_) -> list[str]:
    return ["-i", source, "-c:v", "copy", "-an"]


def _audio(source: str, **_) -> list[str]:
    return ["-i", source, "-vn", "-c:a", "libmp3lame", "-q:a", "2"]


def _resize(source: str, width=1280, **_) -> list[str]:
    return ["-i", source, "-vf", f"scale={int(width)}:-2", "-c:a", "copy"]


def _subtitles(source: str, subtitles="", **_) -> list[str]:
    srt = tools.inside(str(subtitles)).as_posix().replace(":", r"\:").replace("'", r"\'")
    return ["-i", source, "-vf", f"subtitles='{srt}'", "-c:a", "copy"]


def _thumbnail(source: str, start="0", **_) -> list[str]:
    return ["-ss", _time(start), "-i", source, "-frames:v", "1"]


OPERATIONS: dict[str, Callable[..., list[str]]] = {
    "trim": _trim, "speed": _speed, "mute": _mute, "extract_audio": _audio, "resize": _resize,
    "subtitles": _subtitles, "thumbnail": _thumbnail,
}


def _concat(inputs: list, output: str) -> str:
    listing = tools.inside(output + ".parts.txt")
    files = [tools.inside(str(name)) for name in inputs]
    for file in files:
        if not file.is_file():
            raise FileNotFoundError(file.name)
    listing.write_text("".join(f"file '{f.as_posix()}'\n" for f in files), encoding="utf-8")
    try:
        return _run(["-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy"], output)
    finally:
        listing.unlink(missing_ok=True)


def _run(args: list[str], output: str) -> str:
    target = tools.inside(output)
    done = subprocess.run([_ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", *args, str(target)],
                          capture_output=True, text=True, timeout=TIMEOUT, check=False)
    if done.returncode != 0:
        raise RuntimeError(done.stderr.strip()[-400:] or "ffmpeg failed")
    return f"made {target.name} ({target.stat().st_size} bytes)"


def video_edit(operation: str, output: str, input: str = "", inputs: list | None = None, **options) -> str:
    """One edit: trim, speed, mute, extract_audio, resize, subtitles, thumbnail, or concat (join inputs in order)."""
    if operation == "concat":
        return _concat(inputs or [], output)
    build = OPERATIONS.get(operation)
    if build is None:
        raise ValueError(f"unknown operation {operation!r}; use concat or one of {', '.join(OPERATIONS)}")
    source = tools.inside(input)
    if not source.is_file():
        raise FileNotFoundError(input)
    return _run(build(str(source), **options), output)
