"""``ocade-companion`` command line.

    pair [CODE] [--name NAME]     pair this machine with the 6-digit code from the website
    run [--mode auto|tray|float|headless]
                                  start the engine supervisor and task relay
    status                        show pairing, kill switch and token storage state
    kill-switch on|off            refuse all tasks and approvals until switched off
    install [--channel stable|main] [--dry-run]
                                  run the repository's installer for the engine
    uninstall [--yes] [--dry-run] stop the companion and remove its autostart entries, local
                                  pairing material, data directory and executable
"""

import argparse
import logging
import os
import signal
import sys
import threading
from collections.abc import Callable, Sequence
from pathlib import Path

import httpx

from companion.config import load_config
from companion.errors import CompanionError
from companion.home import companion_dir
from companion.installer import engine_on_path, plan_install, run_install
from companion.pairing import PairingClient, enroll, load_device
from companion.permissions import KillSwitch
from companion.pidfile import RunLock
from companion.redact import RedactingFilter
from companion.token_store import TokenStore
from companion.uninstall import Host, UninstallPaths, plan_uninstall, run_uninstall

LOG_FILE = "companion.log"
DEFAULT_DEVICE_NAME = "ocade-companion"



def _configure_logging(directory: Path) -> None:
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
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
    lock = RunLock(directory)
    if not lock.acquire():
        raise CompanionError("another ocade-companion is already running for this OCADE home")
    try:
        _configure_logging(directory)
        companion = build_companion(load_config(directory / "config.json"), directory=directory)
        _exit_on_sigterm(companion, lock)
        try:
            companion.start()
            _show(companion, args.mode)
        finally:
            companion.quit()
    finally:
        lock.release()
    return 0


def _exit_on_sigterm(companion=None, lock=None) -> None:
    """SIGTERM (sent by ``uninstall``) unwinds into ``companion.quit()``, which stops the engine.

    The engine runs in its own session, so without this a terminated companion would orphan it.

    On macOS the tray blocks the main thread in the Cocoa run loop, which never gives Python a chance
    to run a signal handler, so SIGTERM would be ignored. There a thread waits for the signal itself,
    quits the companion and exits.
    """
    if sys.platform == "darwin" and companion is not None:
        signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGTERM})  # threads started later inherit the mask

        def wait_and_quit() -> None:
            signal.sigwait({signal.SIGTERM})
            try:
                companion.quit()
            finally:
                if lock is not None:
                    lock.release()
                os._exit(0)

        threading.Thread(target=wait_and_quit, name="sigterm-watcher", daemon=True).start()
        return

    def handler(_signum, _frame) -> None:
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, handler)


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


def _cmd_uninstall(args: argparse.Namespace) -> int:
    paths = UninstallPaths.from_environment()
    plan = plan_uninstall(platform=_platform_name(), paths=paths, host=Host(),
                          store=TokenStore(paths.companion_dir))
    confirm = _ask_yes_no if sys.stdin.isatty() else None
    return run_uninstall(plan, yes=args.yes, dry_run=args.dry_run, confirm=confirm)


def _ask_yes_no(question: str) -> bool:
    return input(question).strip().lower() in ("y", "yes")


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
    install = sub.add_parser("install", help="install or update the engine")
    install.add_argument("--channel", choices=("stable", "main"), default="stable")
    install.add_argument("--dry-run", action="store_true", help="print the command and run nothing")
    uninstall = sub.add_parser("uninstall", help="stop the companion and remove it from this machine")
    uninstall.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    uninstall.add_argument("--dry-run", action="store_true", help="list what would be removed and change nothing")
    return parser


COMMANDS: dict[str, Callable[[argparse.Namespace], int]] = {
    "pair": _cmd_pair,
    "run": _cmd_run,
    "status": _cmd_status,
    "kill-switch": _cmd_kill,
    "install": _cmd_install,
    "uninstall": _cmd_uninstall,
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
