"""``ocade-companion uninstall``: stop the companion and remove what it left on this machine.

The uninstaller first builds a plan, a tuple of ``Item`` records, and only then acts on it. An item
with ``apply`` is a change. An item without one says what stays and why. ``--dry-run`` prints the
plan and changes nothing. A real run asks for confirmation (``--yes`` skips the prompt), applies the
items in order and prints what was removed, what failed and what was left.

Order: engage the kill switch, stop the running companion, remove autostart entries, delete local
pairing material, remove the companion directory, remove the companion executable. If the stop fails,
nothing after it runs: the companion is still up and must keep seeing the kill switch. On Windows a
running executable cannot be deleted, so a detached ``cmd`` removes it a few seconds after this
command exits.

What stays:

* The account and the device record on the server. Only the local copy of the pairing material
  (device token and engine key, in the keyring or the ``.secret`` fallback files) is deleted.
* The OCADE home and the engine. They belong to ``ocade``, not to the companion.
* A companion installed as a Python package. ``pip uninstall ocade-companion`` removes that.

Autostart entries are looked up by fixed names (``AUTOSTART_NAME``, ``LAUNCH_AGENT_LABEL``). The
current installer creates none. An installer that adds one must use these names, or this module
will not find it. Each platform's removal is one entry in ``AUTOSTART``.

The running companion is found through the PID file and its lock (``companion.pidfile``), never by
argv. On posix it gets SIGTERM, and its handler stops the engine through the supervisor. Windows has
no such signal, so ``taskkill /T`` ends the companion and its engine child by PID.
"""

import os
import shutil
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from companion.errors import CompanionError
from companion.home import companion_dir, ocade_home
from companion.permissions import KillSwitch
from companion.pidfile import running_pid
from companion.token_store import DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT, TokenStore

AUTOSTART_NAME = "ocade-companion"
LAUNCH_AGENT_LABEL = "com.ocade.companion"
EXECUTABLE_NAMES = frozenset({"ocade-companion", "ocade-companion.exe"})
WINDOWS_RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
STOP_TIMEOUT_SECONDS = 15.0
COMMAND_TIMEOUT_SECONDS = 30


class UninstallError(CompanionError):
    """One uninstall step could not be completed."""


@dataclass(frozen=True)
class Item:
    """One line of the plan: ``apply`` makes a change; without it, the text says what stays."""

    text: str
    apply: Callable[[], None] | None = None
    required: bool = False  # when it fails, no later step runs (stopping must succeed before removal)


@dataclass(frozen=True)
class UninstallPaths:
    companion_dir: Path
    ocade_home: Path
    home: Path
    xdg_config_home: Path
    appdata: Path | None
    executable: Path | None  # the frozen companion binary; None when installed as a Python package

    @classmethod
    def from_environment(cls) -> "UninstallPaths":
        home = Path.home()
        xdg = os.environ.get("XDG_CONFIG_HOME", "").strip()
        appdata = os.environ.get("APPDATA", "").strip()
        frozen = getattr(sys, "frozen", False)
        return cls(
            companion_dir=companion_dir(),
            ocade_home=ocade_home(),
            home=home,
            xdg_config_home=Path(xdg) if xdg else home / ".config",
            appdata=Path(appdata) if appdata else None,
            executable=Path(sys.executable).resolve() if frozen else None,
        )


class RunKey(Protocol):
    """The per-user Windows Run key (``HKCU\\...\\Run``)."""

    def has(self, name: str) -> bool: ...
    def delete(self, name: str) -> None: ...


class WindowsRunKey:
    def has(self, name: str) -> bool:
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, WINDOWS_RUN_KEY) as key:
                winreg.QueryValueEx(key, name)
        except FileNotFoundError:
            return False
        return True

    def delete(self, name: str) -> None:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, WINDOWS_RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
            winreg.DeleteValue(key, name)


def _run_command(argv: Sequence[str]) -> int:
    return subprocess.run(list(argv), check=False, capture_output=True,
                          timeout=COMMAND_TIMEOUT_SECONDS).returncode


def _spawn_detached(command_line: str, env: Mapping[str, str] | None = None) -> None:
    """Start a Windows ``cmd`` line that outlives this process (used to delete our own executable).

    *env* adds variables to the child's environment: paths travel there, not in the line (see
    ``_windows_deferred_delete``)."""
    # DETACHED_PROCESS: no console window, and the child is not tied to ours.
    flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(command_line, creationflags=flags, env={**os.environ, **(env or {})}, close_fds=True,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


@dataclass(frozen=True)
class Host:
    """Everything the uninstaller does to the operating system outside plain file removal."""

    runner: Callable[[Sequence[str]], int] = _run_command
    spawn_detached: Callable[[str, Mapping[str, str]], None] = _spawn_detached
    run_key: Callable[[], RunKey] = WindowsRunKey
    kill: Callable[[int, int], None] = os.kill
    uid: Callable[[], int] = lambda: os.getuid()  # posix only; looked up when called, for macOS alone
    sleep: Callable[[float], None] = time.sleep
    clock: Callable[[], float] = time.monotonic


# -- stopping the running companion ---------------------------------------------------------------


def _sigterm(pid: int, host: Host) -> None:
    host.kill(pid, signal.SIGTERM)


def _taskkill(pid: int, host: Host) -> None:
    code = host.runner(("taskkill", "/PID", str(pid), "/T", "/F"))
    if code != 0:
        raise UninstallError(f"taskkill exited {code}")


STOPPERS: dict[str, Callable[[int, Host], None]] = {
    "linux": _sigterm,
    "macos": _sigterm,
    "windows": _taskkill,
}


def _stop_items(platform: str, paths: UninstallPaths, host: Host) -> list[Item]:
    pid = running_pid(paths.companion_dir)
    if pid is None:
        return [Item("no running companion found (engine and tray are not running under it)")]

    def stop() -> None:
        # The prompt can take minutes: the companion may have quit meanwhile, or another process may
        # hold the PID now. Ask the lock again and signal only the holder it names right now.
        current = running_pid(paths.companion_dir)
        if current is None:
            return
        STOPPERS[platform](current, host)
        deadline = host.clock() + STOP_TIMEOUT_SECONDS
        while running_pid(paths.companion_dir) is not None:
            if host.clock() >= deadline:
                raise UninstallError(f"companion pid {pid} still running after {STOP_TIMEOUT_SECONDS:.0f}s")
            host.sleep(0.2)

    return [Item(f"stop the running companion, its tray and its engine (pid {pid})", stop, required=True)]


# -- autostart entries, one function per platform -------------------------------------------------


def _remove_file_item(path: Path, what: str) -> Item:
    if not path.exists():
        return Item(f"no {what} at {path}")
    return Item(f"remove {what} {path}", lambda: path.unlink(missing_ok=True))


def _linux_autostart(paths: UninstallPaths, _host: Host) -> list[Item]:
    desktop = paths.xdg_config_home / "autostart" / f"{AUTOSTART_NAME}.desktop"
    return [_remove_file_item(desktop, "XDG autostart entry")]


def _macos_autostart(paths: UninstallPaths, host: Host) -> list[Item]:
    plist = paths.home / "Library" / "LaunchAgents" / f"{LAUNCH_AGENT_LABEL}.plist"
    if not plist.exists():
        return [Item(f"no LaunchAgent at {plist}")]

    def remove() -> None:
        # Unload first; a non-zero exit only means the agent was not loaded.
        host.runner(("launchctl", "bootout", f"gui/{host.uid()}", str(plist)))
        plist.unlink(missing_ok=True)

    return [Item(f"unload and remove LaunchAgent {plist}", remove)]


def _windows_autostart(paths: UninstallPaths, host: Host) -> list[Item]:
    run_key = host.run_key()
    if run_key.has(AUTOSTART_NAME):
        registry = Item(f"remove registry value HKCU\\{WINDOWS_RUN_KEY}\\{AUTOSTART_NAME}",
                        lambda: run_key.delete(AUTOSTART_NAME))
    else:
        registry = Item(f"no registry value HKCU\\{WINDOWS_RUN_KEY}\\{AUTOSTART_NAME}")
    if paths.appdata is None:
        return [registry, Item("no Startup folder: APPDATA is not set")]
    startup = paths.appdata / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
    return [registry, _remove_file_item(startup / f"{AUTOSTART_NAME}.lnk", "Startup shortcut")]


AUTOSTART: dict[str, Callable[[UninstallPaths, Host], list[Item]]] = {
    "linux": _linux_autostart,
    "macos": _macos_autostart,
    "windows": _windows_autostart,
}


# -- pairing material, data and executable --------------------------------------------------------


def _pairing_items(store: TokenStore) -> list[Item]:
    items = []
    for account, label in ((DEVICE_TOKEN_ACCOUNT, "paired device token"), (ENGINE_KEY_ACCOUNT, "engine key")):
        if store.load(account) is None:
            items.append(Item(f"no local {label} stored"))
        else:
            items.append(Item(f"delete the local {label} (keyring and file)",
                              lambda account=account: store.delete(account)))
    items.append(Item("your account and this device's record stay on the server; "
                      "remove the device on the website to revoke it there"))
    return items


def _refuse_protected(target: Path, protected: Sequence[Path]) -> None:
    resolved = target.resolve()
    if resolved == Path(resolved.anchor):
        raise UninstallError(f"refusing to remove {target}: it is a filesystem root")
    for keep in protected:
        kept = keep.resolve()
        if resolved == kept or resolved in kept.parents:
            raise UninstallError(f"refusing to remove {target}: it holds {keep}")


def _data_dir_items(paths: UninstallPaths) -> list[Item]:
    target = paths.companion_dir
    if not target.exists():
        return [Item(f"no companion directory at {target}")]

    def remove() -> None:
        _refuse_protected(target, (paths.home, paths.ocade_home))
        shutil.rmtree(target)

    return [Item(f"remove the companion directory {target} (config, log, kill switch, secret files)", remove)]


def _install_items(platform: str, paths: UninstallPaths, host: Host) -> list[Item]:
    exe = paths.executable
    if exe is None:
        return [Item("the companion is installed as a Python package; "
                     "remove it with: pip uninstall ocade-companion")]
    if exe.name not in EXECUTABLE_NAMES or not exe.is_file():
        return [Item(f"left {exe}: it is not an ocade-companion executable")]
    if platform == "windows":
        return [_windows_deferred_delete(exe, paths, host)]

    def remove() -> None:
        _refuse_protected(exe, (paths.home, paths.ocade_home))
        exe.unlink()
        folder = exe.parent
        if folder.name == AUTOSTART_NAME and not any(folder.iterdir()):
            folder.rmdir()

    return [Item(f"remove the companion executable {exe}", remove)]


def _windows_deferred_delete(exe: Path, paths: UninstallPaths, host: Host) -> Item:
    """Windows will not delete a running executable, and the executable is this process.

    A detached ``cmd`` waits a few seconds for this command to exit, then deletes it (and its folder
    when that folder is the companion's own and is left empty; ``rmdir`` without ``/s`` refuses a
    folder that still has files).
    """
    def schedule() -> None:
        _refuse_protected(exe, (paths.home, paths.ocade_home))
        # cmd expands %NAME% in a command line and cannot escape a literal %, so a path such as
        # C:\Users\50%OFF\... would be rewritten. Paths go through environment variables instead:
        # the value of an expanded variable is not expanded again.
        env = {"OCADE_UNINSTALL_EXE": str(exe)}
        line = 'cmd /c ping -n 4 127.0.0.1 >nul & del /f /q "%OCADE_UNINSTALL_EXE%"'
        if exe.parent.name == AUTOSTART_NAME:
            env["OCADE_UNINSTALL_DIR"] = str(exe.parent)
            line += ' & rmdir "%OCADE_UNINSTALL_DIR%"'
        host.spawn_detached(line, env)

    return Item(f"remove the companion executable {exe} a few seconds after this command exits", schedule)


def _kill_switch_items(paths: UninstallPaths) -> list[Item]:
    if not paths.companion_dir.exists():
        return []
    switch = KillSwitch(paths.companion_dir)
    return [Item("engage the kill switch so no task or approval is accepted during removal", switch.engage)]


def plan_uninstall(*, platform: str, paths: UninstallPaths, host: Host, store: TokenStore) -> tuple[Item, ...]:
    """Every step for ``platform`` (``linux``, ``macos`` or ``windows``). Planning changes nothing."""
    if platform not in AUTOSTART:
        raise ValueError(f"platform must be one of {sorted(AUTOSTART)}")
    return (
        *_kill_switch_items(paths),
        *_stop_items(platform, paths, host),
        *AUTOSTART[platform](paths, host),
        *_pairing_items(store),
        *_data_dir_items(paths),
        *_install_items(platform, paths, host),
        Item(f"the OCADE home {paths.ocade_home} and the engine stay; they belong to ocade"),
    )


# -- running the plan ------------------------------------------------------------------------------


@dataclass(frozen=True)
class Report:
    done: tuple[str, ...]
    failed: tuple[str, ...]
    left: tuple[str, ...]


def execute(plan: Sequence[Item]) -> Report:
    """Apply each step in order. A failed ``required`` step leaves every later step undone.

    That keeps the kill switch file, which lives in the companion directory, in place while a
    companion that would not stop is still running.
    """
    done: list[str] = []
    failed: list[str] = []
    left = [item.text for item in plan if item.apply is None]
    for index, item in enumerate(plan):
        if item.apply is None:
            continue
        try:
            item.apply()
        except (OSError, subprocess.SubprocessError, CompanionError) as exc:
            failed.append(f"{item.text}: {exc}")
            if item.required:
                left.extend(f"not attempted: {later.text}" for later in plan[index + 1:] if later.apply)
                left.append("the companion is still running and the kill switch stays on; "
                            "quit it from the tray, then run uninstall again")
                break
        else:
            done.append(item.text)
    return Report(done=tuple(done), failed=tuple(failed), left=tuple(left))


def _print_section(title: str, lines: Sequence[str], out: Callable[[str], None]) -> None:
    if lines:
        out(title)
        for line in lines:
            out(f"  - {line}")


def run_uninstall(plan: Sequence[Item], *, yes: bool, dry_run: bool,
                  confirm: Callable[[str], bool] | None, out: Callable[[str], None] = print) -> int:
    """Print the plan, confirm, apply it and print the summary. Returns the exit code.

    ``confirm`` is None when nobody can answer (stdin is not a terminal); without ``--yes`` that is a
    refusal, never a hang.
    """
    actions = [item.text for item in plan if item.apply is not None]
    _print_section("will do:" if not dry_run else "would do (dry run, nothing changed):", actions, out)
    _print_section("will leave:", [item.text for item in plan if item.apply is None], out)
    if dry_run:
        return 0
    if not actions:
        out("nothing to remove")
        return 0
    if not yes:
        if confirm is None:
            out("refusing to uninstall without confirmation; pass --yes to skip the prompt")
            return 2
        if not confirm("Remove the items above? [y/N] "):
            out("cancelled; nothing changed")
            return 1
    report = execute(plan)
    _print_section("done:", report.done, out)
    _print_section("failed:", report.failed, out)
    _print_section("left:", report.left, out)
    return 1 if report.failed else 0
