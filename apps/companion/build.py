"""Build the companion executable with PyInstaller.

    python build.py             build (needs the 'build' extra: pip install -e .[build])
    python build.py --dry-run   print the PyInstaller command and exit without building

Output goes to apps/companion/dist/. The tray build is windowed on Windows and macOS so no console opens.

pystray picks its backend by importing it at run time, which PyInstaller cannot see, so the backend
module for each target is named explicitly. Without it the frozen tray has no backend.
The build interpreter must have a working tkinter (``ldd`` on its _tkinter module shows nothing
"not found"); a build without one still produces a binary, which runs headless.
"""

import argparse
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NAME = "ocade-companion"
BUILD_TIMEOUT_SECONDS = 3600  # a cold PyInstaller onefile build takes minutes; an hour means it is stuck
PYSTRAY_BACKEND = {"linux": "pystray._xorg", "macos": "pystray._darwin", "windows": "pystray._win32"}


def target_platform() -> str:
    if sys.platform == "win32":
        return "windows"
    return "macos" if sys.platform == "darwin" else "linux"


def build_command(*, root: Path, target: str, python: str = sys.executable) -> list[str]:
    cmd = [
        python, "-m", "PyInstaller", "--noconfirm", "--clean", "--onefile",
        "--name", NAME,
        "--paths", str(root),
        "--distpath", str(root / "dist"),
        "--workpath", str(root / "build" / "pyinstaller"),
        "--specpath", str(root / "build"),
        "--hidden-import", PYSTRAY_BACKEND[target],
    ]
    if target != "linux":
        cmd.append("--windowed")
    cmd.append(str(root / "companion" / "__main__.py"))
    return cmd


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the OCADE companion executable")
    parser.add_argument("--dry-run", action="store_true", help="print the command and build nothing")
    args = parser.parse_args(argv)
    cmd = build_command(root=ROOT, target=target_platform())
    if args.dry_run:
        print(json.dumps({"command": cmd}, indent=2))
        return 0
    if importlib.util.find_spec("PyInstaller") is None:
        print("PyInstaller is not installed; run: pip install -e .[build]", file=sys.stderr)
        return 2
    try:
        return subprocess.run(cmd, check=False, timeout=BUILD_TIMEOUT_SECONDS).returncode
    except subprocess.TimeoutExpired:
        print(f"build did not finish within {BUILD_TIMEOUT_SECONDS} seconds", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
