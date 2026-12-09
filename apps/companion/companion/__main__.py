"""``ocade-companion`` command line.

    pair [CODE] [--name NAME]     pair this machine with the 6-digit code from the website
    run [--mode auto|tray|float|headless]
                                  start the engine supervisor and task relay
    status                        show pairing, kill switch and token storage state
    kill-switch on|off            refuse all tasks and approvals until switched off
    tray-mode auto-hide|always-on what the tray does after a task (auto-hide is the default)
    install [--channel stable|main] [--dry-run]
                                  run the repository's installer for the engine
"""

import argparse
import logging
import sys
from collections.abc import Callable, Sequence
from pathlib import Path

import httpx

from companion.config import load_config
from companion.errors import CompanionError
from companion.home import companion_dir
from companion.installer import engine_on_path, plan_install, run_install
from companion.pairing import PairingClient, enroll, load_device
from companion.permissions import KillSwitch
from companion.private_files import create_private
from companion.redact import RedactingFilter
from companion.token_store import TokenStore
from companion.tray_mode import TrayMode, load_tray_mode, save_tray_mode

LOG_FILE = "companion.log"
DEFAULT_DEVICE_NAME = "ocade-companion"



def _configure_logging(directory: Path) -> None:
    create_private(directory / LOG_FILE)  # before FileHandler opens it: the log holds task text
    handler = logging.FileHandler(directory / LOG_FILE, encoding="utf-8")
    handler.addFilter(RedactingFilter())
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.addHandler(handler)
    logging.getLogger("httpx").setLevel(logging.WARNING)


def _cmd_pair(args: argparse.Namespace) -> int:
    directory = companion_dir()
    config = load_config(directory / "config.json")
    if not (config.supabase_url and config.publishable_key):
        print("pairing needs supabase_url and publishable_key in config.json", file=sys.stderr)
        return 2
    code = args.code if args.code is not None else input("Pairing code: ").strip()
    with httpx.Client(timeout=httpx.Timeout(10.0)) as http:
        client = PairingClient(
            base_url=config.supabase_url, publishable_key=config.publishable_key, http=http,
            device_name=args.name, platform=_platform_name())
        where = enroll(code, client=client, store=TokenStore(directory))
    print(f"paired; the device token is stored in the {where}")
    return 0


def _cmd_run(args: argparse.Namespace) -> int:
    from companion.controller import build_companion

    directory = companion_dir()
    _configure_logging(directory)
    companion = build_companion(load_config(directory / "config.json"), directory=directory)
    companion.start()
    try:
        _show(companion, args.mode)
    finally:
        companion.quit()
    return 0


def _show(companion, mode: str) -> None:
    """Pick the front end: tray, floating bar, or headless wait. Explicit modes fail loudly if unusable."""
    from companion import floating_bar, tray

    if mode in ("auto", "tray") and tray.tray_available():
        tray.run_tray(companion)
        return
    if mode == "tray":
        raise CompanionError("tray needs pystray and Pillow (the 'tray' extra) and a display")
    if mode in ("auto", "float") and floating_bar.run_floating_bar(companion):
        return
    if mode == "float":
        raise CompanionError("floating bar needs a display and tkinter")
    companion.wait()


def _cmd_status(_args: argparse.Namespace) -> int:
    directory = companion_dir()
    store = TokenStore(directory)
    print(f"paired: {'yes' if load_device(store) else 'no'}")
    print(f"kill switch: {'on' if KillSwitch(directory).engaged() else 'off'}")
    print(f"tray mode: {load_tray_mode(directory).value.replace('_', '-')}")
    print(f"engine on PATH: {'yes' if engine_on_path() else 'no'}")
    return 0


def _cmd_kill(args: argparse.Namespace) -> int:
    switch = KillSwitch(companion_dir())
    if args.state == "on":
        switch.engage()
    else:
        switch.release()
    print(f"kill switch {args.state}")
    return 0


def _cmd_tray_mode(args: argparse.Namespace) -> int:
    directory = companion_dir()
    mode = TrayMode.ALWAYS_ON if args.mode == "always-on" else TrayMode.AUTO_HIDE
    save_tray_mode(directory, mode)
    print(f"tray mode: {args.mode}")
    return 0


def _repo_root() -> Path:
    """The checkout that holds ``scripts/``, found at call time: a frozen build has a different ``__file__``."""
    here = Path(__file__).resolve()
    candidate = here.parents[3] if len(here.parents) > 3 else here.parent
    if not (candidate / "scripts" / "install.sh").is_file():
        raise CompanionError("installer scripts not found; the install step needs a repository checkout")
    return candidate


def _cmd_install(args: argparse.Namespace) -> int:
    plan = plan_install(platform=_platform_name(), repo_root=_repo_root(), channel=args.channel)
    return run_install(plan, dry_run=args.dry_run)


def _platform_name() -> str:
    if sys.platform == "win32":
        return "windows"
    return "macos" if sys.platform == "darwin" else "linux"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="ocade-companion", description="OCADE companion")
    sub = parser.add_subparsers(dest="command", required=True)
    pair = sub.add_parser("pair", help="pair with the website code")
    pair.add_argument("code", nargs="?", help="6-digit code (prompted for when omitted)")
    pair.add_argument("--name", default=DEFAULT_DEVICE_NAME, help="device name shown on the website")
    run = sub.add_parser("run", help="run the supervisor and relay")
    run.add_argument("--mode", choices=("auto", "tray", "float", "headless"), default="auto")
    sub.add_parser("status", help="show companion state")
    kill = sub.add_parser("kill-switch", help="refuse all tasks and approvals")
    kill.add_argument("state", choices=("on", "off"))
    tray = sub.add_parser("tray-mode", help="leave the tray after each task, or keep it visible")
    tray.add_argument("mode", choices=("auto-hide", "always-on"))
    install = sub.add_parser("install", help="install or update the engine")
    install.add_argument("--channel", choices=("stable", "main"), default="stable")
    install.add_argument("--dry-run", action="store_true", help="print the command and run nothing")
    return parser


COMMANDS: dict[str, Callable[[argparse.Namespace], int]] = {
    "pair": _cmd_pair,
    "run": _cmd_run,
    "status": _cmd_status,
    "kill-switch": _cmd_kill,
    "tray-mode": _cmd_tray_mode,
    "install": _cmd_install,
}


def main(argv: Sequence[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        return COMMANDS[args.command](args)
    except CompanionError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
