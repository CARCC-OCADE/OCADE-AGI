"""Build the companion executable with PyInstaller.

    python build.py             build (needs the 'build' extra: pip install -e .[build])
    python build.py --dry-run   print the PyInstaller command and write the notices, without building

Output goes to apps/companion/dist/. The tray build is windowed on Windows and macOS so no console opens.

pystray picks its backend by importing it at run time, which PyInstaller cannot see, so the backend
module for each target is named explicitly. Without it the frozen tray has no backend.
The build interpreter must have a working tkinter (``ldd`` on its _tkinter module shows nothing
"not found"); a build without one still produces a binary, which runs headless.

The LGPL packages the tray bundles (pystray, and python-xlib which pystray needs on Linux) make the
build ship their licence texts and a SOURCE-OFFER.txt next to the executable. They are read from the
installed distributions' metadata, never imported, so the notices can be written on any machine.
"""

import argparse
import importlib.metadata
import importlib.util
import json
import subprocess
import sys
from collections.abc import Callable, Iterable
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NAME = "ocade-companion"
BUILD_TIMEOUT_SECONDS = 3600  # a cold PyInstaller onefile build takes minutes; an hour means it is stuck
PYSTRAY_BACKEND = {"linux": "pystray._xorg", "macos": "pystray._darwin", "windows": "pystray._win32"}
SOURCE_REPO_URL = "https://github.com/CARCC-OCADE/OCADE-AGI"
LGPL_UPSTREAM = {
    "pystray": "https://github.com/moses-palmer/pystray",
    "python-xlib": "https://github.com/python-xlib/python-xlib",
}
SOURCE_OFFER_NAME = "SOURCE-OFFER.txt"
LICENCE_DIR_NAME = "licenses"


class NoticeError(RuntimeError):
    """A bundled LGPL package has no licence text to copy, so the build must not ship it silently."""


def target_platform() -> str:
    if sys.platform == "win32":
        return "windows"
    return "macos" if sys.platform == "darwin" else "linux"


def build_command(*, root: Path, target: str, python: str = sys.executable, dist: Path | None = None) -> list[str]:
    cmd = [
        python, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile",
        "--name", NAME,
        "--paths", str(root),
        "--distpath", str(dist or root / "dist"),
        "--workpath", str(root / "build" / "pyinstaller"),
        "--specpath", str(root / "build"),
        "--hidden-import", PYSTRAY_BACKEND[target],
    ]
    if target != "linux":
        cmd.append("--windowed")
    cmd.append(str(root / "companion" / "__main__.py"))
    return cmd


def _is_licence_file(name: str) -> bool:
    return name.upper().startswith(("LICENSE", "COPYING"))


def _source_offer(bundled: Iterable[tuple[str, str, str, str]]) -> str:
    lines = [
        "Source offer for the OCADE companion",
        "",
        "The companion executable in this folder includes the LGPL-licensed components listed below.",
        "Their licence texts are in the licenses/ folder next to this file.",
        "",
    ]
    lines += [
        f"- {name} {version} (licence: {licence}): source at {upstream}"
        for name, version, licence, upstream in bundled
    ]
    lines += [
        "",
        f"The OCADE companion source is at {SOURCE_REPO_URL}.",
        "",
    ]
    return "\n".join(lines)


def write_notices(
    out_dir: Path,
    *,
    lookup: Callable[[str], importlib.metadata.Distribution] = importlib.metadata.distribution,
) -> list[Path]:
    """Copy the licence texts of the installed LGPL packages into ``out_dir`` and write SOURCE-OFFER.txt.

    A package that is not installed is not bundled, so it is skipped. An installed one with no licence
    file in its distribution is an error: shipping LGPL code without its text is not allowed.
    """
    written: list[Path] = []
    bundled: list[tuple[str, str, str, str]] = []
    for name, upstream in LGPL_UPSTREAM.items():
        try:
            dist = lookup(name)
        except importlib.metadata.PackageNotFoundError:
            continue
        texts = [f for f in (dist.files or []) if _is_licence_file(f.name)]
        if not texts:
            raise NoticeError(f"{name} {dist.version} has no licence file; refusing to bundle it")
        licence_dir = out_dir / LICENCE_DIR_NAME
        licence_dir.mkdir(parents=True, exist_ok=True)
        for file in texts:
            target = licence_dir / f"{name}-{dist.version}-{file.name}"
            target.write_bytes(dist.locate_file(file).read_bytes())
            written.append(target)
        bundled.append((name, dist.version, dist.metadata.get("License") or "see the licence file", upstream))
    out_dir.mkdir(parents=True, exist_ok=True)
    offer = out_dir / SOURCE_OFFER_NAME
    offer.write_text(_source_offer(bundled), encoding="utf-8")
    written.append(offer)
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the OCADE companion executable")
    parser.add_argument("--dry-run", action="store_true",
                        help="print the command and write the notices, but build nothing")
    parser.add_argument("--out-dir", type=Path, default=ROOT / "dist",
                        help="where the executable and its notices go (default: apps/companion/dist)")
    args = parser.parse_args(argv)
    cmd = build_command(root=ROOT, target=target_platform(), dist=args.out_dir)
    if args.dry_run:
        print(json.dumps({"command": cmd}, indent=2))
        return _write_notices_or_fail(args.out_dir)
    if importlib.util.find_spec("PyInstaller") is None:
        print("PyInstaller is not installed; run: pip install -e .[build]", file=sys.stderr)
        return 2
    try:
        code = subprocess.run(cmd, check=False, timeout=BUILD_TIMEOUT_SECONDS).returncode
    except subprocess.TimeoutExpired:
        print(f"build did not finish within {BUILD_TIMEOUT_SECONDS} seconds", file=sys.stderr)
        return 1
    if code != 0:
        return code
    return _write_notices_or_fail(args.out_dir)


def _write_notices_or_fail(out_dir: Path) -> int:
    try:
        write_notices(out_dir)
    except NoticeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
