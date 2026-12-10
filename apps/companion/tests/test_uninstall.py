"""The uninstaller: plan, dry run, confirmation, each platform's autostart removal, and stopping a
running companion through its PID-file lock. Every path is under tmp_path; nothing real is touched."""

import os
import signal
import subprocess
import sys
import textwrap
import threading
from pathlib import Path

import pytest

from companion import controller
from companion.__main__ import main
from companion.home import companion_dir, ocade_home
from companion.permissions import KILL_SWITCH_FILE
from companion.pidfile import PID_FILE, RunLock, running_pid
from companion.token_store import DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT, TokenStore
from companion.uninstall import (
    AUTOSTART,
    AUTOSTART_NAME,
    LAUNCH_AGENT_LABEL,
    Host,
    UninstallPaths,
    execute,
    plan_uninstall,
    run_uninstall,
)

COMPANION_SRC = Path(__file__).resolve().parents[1]


class FakeRunKey:
    def __init__(self, names: set[str]) -> None:
        self.names = set(names)

    def has(self, name: str) -> bool:
        return name in self.names

    def delete(self, name: str) -> None:
        self.names.remove(name)


class Recorder:
    def __init__(self, code: int = 0, on_call=None) -> None:
        self.calls: list[tuple[str, ...]] = []
        self._code = code
        self._on_call = on_call

    def __call__(self, argv) -> int:
        self.calls.append(tuple(argv))
        if self._on_call is not None:
            self._on_call()
        return self._code


def _paths(tmp_path: Path, *, executable: Path | None = None, appdata: bool = True) -> UninstallPaths:
    home = tmp_path / "home"
    return UninstallPaths(
        companion_dir=companion_dir(),
        ocade_home=ocade_home(),
        home=home,
        xdg_config_home=home / ".config",
        appdata=home / "AppData" / "Roaming" if appdata else None,
        executable=executable,
    )


def _host(**overrides) -> Host:
    def no_kill(pid, sig):
        raise AssertionError("no process may be signalled in this test")

    values = {"runner": Recorder(), "run_key": lambda: FakeRunKey(set()), "kill": no_kill,
              "uid": lambda: 501, "sleep": lambda _s: None}
    values.update(overrides)
    return Host(**values)


def _touch(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("x", encoding="utf-8")
    return path


def _installed(paths: UninstallPaths) -> TokenStore:
    """A paired companion: config and log in its directory, a device token and an engine key stored."""
    _touch(paths.companion_dir / "config.json")
    _touch(paths.companion_dir / "companion.log")
    store = TokenStore(paths.companion_dir)
    store.save(DEVICE_TOKEN_ACCOUNT, "device-token-value")
    store.save(ENGINE_KEY_ACCOUNT, "engine-key-value")
    return store


def _actions(plan) -> list[str]:
    return [item.text for item in plan if item.apply is not None]


# -- the PID-file lock ----------------------------------------------------------------------------


def test_the_lock_holder_is_the_running_companion_and_a_stale_file_is_not(tmp_path):
    lock = RunLock(tmp_path)
    assert lock.acquire()
    assert running_pid(tmp_path) == os.getpid()
    assert RunLock(tmp_path).acquire() is False  # a second companion on the same home is refused

    lock.release()
    assert running_pid(tmp_path) is None and not (tmp_path / PID_FILE).exists()

    (tmp_path / PID_FILE).write_text("12345\n", encoding="utf-8")  # left by a crash, nobody holds it
    assert running_pid(tmp_path) is None


def test_run_refuses_to_start_a_second_companion(state_dir, capsys):
    lock = RunLock(state_dir)
    assert lock.acquire()
    try:
        assert main(["run", "--mode", "headless"]) == 1
    finally:
        lock.release()
    assert "already running" in capsys.readouterr().err


@pytest.mark.skipif(sys.platform == "win32", reason="posix stop path: SIGTERM to the lock holder")
def test_a_real_running_companion_is_stopped_by_sigterm(tmp_path):
    paths = _paths(tmp_path)
    paths.companion_dir.mkdir(parents=True)
    child = textwrap.dedent(f"""
        import signal, sys, time
        from pathlib import Path
        from companion.pidfile import RunLock
        lock = RunLock(Path({str(paths.companion_dir)!r}))
        assert lock.acquire()
        def handler(*_):
            raise SystemExit(0)
        signal.signal(signal.SIGTERM, handler)
        try:
            print("ready", flush=True)  # inside try: a SIGTERM right after it must still clean up
            while True:
                time.sleep(0.05)
        finally:
            Path({str(tmp_path / "cleaned-up")!r}).write_text("yes")
            lock.release()
    """)
    proc = subprocess.Popen([sys.executable, "-c", child], cwd=COMPANION_SRC, stdout=subprocess.PIPE, text=True)
    try:
        assert proc.stdout.readline().strip() == "ready"
        plan = plan_uninstall(platform="linux", paths=paths, host=Host(), store=TokenStore(paths.companion_dir))
        assert any(f"pid {proc.pid}" in text for text in _actions(plan))

        report = execute(plan)

        assert report.failed == ()
        assert proc.wait(timeout=10) == 0
        assert (tmp_path / "cleaned-up").exists()  # the handler unwound into the cleanup path
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


def test_windows_stops_the_companion_and_its_engine_with_taskkill_by_pid(tmp_path):
    paths = _paths(tmp_path)
    lock = RunLock(paths.companion_dir)
    assert lock.acquire()
    runner = Recorder(on_call=lock.release)  # taskkill ends the process, so the lock goes free

    plan = plan_uninstall(platform="windows", paths=paths, host=_host(runner=runner),
                          store=TokenStore(paths.companion_dir))
    report = execute(plan)

    pid = str(os.getpid())
    assert ("taskkill", "/PID", pid, "/T", "/F") in runner.calls
    assert report.failed == ()


def test_a_companion_that_will_not_stop_keeps_the_kill_switch_and_everything_else(tmp_path):
    paths = _paths(tmp_path)
    store = _installed(paths)
    desktop = _touch(paths.xdg_config_home / "autostart" / f"{AUTOSTART_NAME}.desktop")
    lock = RunLock(paths.companion_dir)
    assert lock.acquire()
    ticks = iter(range(0, 1000, 5))
    try:
        plan = plan_uninstall(platform="linux", paths=paths,
                              host=_host(kill=lambda pid, sig: None, clock=lambda: float(next(ticks))),
                              store=store)
        report = execute(plan)
    finally:
        lock.release()

    assert any("still running" in line for line in report.failed)
    # The still-running companion must keep seeing the kill switch, so nothing after the stop runs.
    assert (paths.companion_dir / KILL_SWITCH_FILE).exists()
    assert desktop.exists() and store.load(DEVICE_TOKEN_ACCOUNT)
    assert any(line.startswith("not attempted: remove the companion directory") for line in report.left)


def test_a_companion_that_quits_while_the_prompt_is_open_is_not_signalled_again(tmp_path):
    paths = _paths(tmp_path)
    _installed(paths)
    lock = RunLock(paths.companion_dir)
    assert lock.acquire()
    plan = plan_uninstall(platform="linux", paths=paths, host=_host(),
                          store=TokenStore(paths.companion_dir))
    lock.release()  # the user quit the companion from the tray while the prompt was open

    report = execute(plan)  # _host() fails the test if anything is signalled

    assert report.failed == ()
    assert not paths.companion_dir.exists()


def test_windows_defers_deleting_the_running_executable(tmp_path):
    exe = _touch(tmp_path / "Programs" / AUTOSTART_NAME / "ocade-companion.exe")
    paths = _paths(tmp_path, executable=exe)
    spawned: list[tuple[str, dict]] = []

    plan = plan_uninstall(platform="windows", paths=paths,
                          host=_host(spawn_detached=lambda line, env: spawned.append((line, dict(env)))),
                          store=TokenStore(paths.companion_dir))
    report = execute(plan)

    assert report.failed == ()
    assert exe.exists()  # this process is the executable; the detached cmd removes it after we exit
    assert len(spawned) == 1
    line, env = spawned[0]
    assert 'del /f /q "%OCADE_UNINSTALL_EXE%"' in line and 'rmdir "%OCADE_UNINSTALL_DIR%"' in line
    assert env == {"OCADE_UNINSTALL_EXE": str(exe), "OCADE_UNINSTALL_DIR": str(exe.parent)}


def test_windows_delete_line_never_carries_the_path(tmp_path):
    exe = _touch(tmp_path / "50%OFF" / AUTOSTART_NAME / "ocade-companion.exe")
    paths = _paths(tmp_path, executable=exe)
    spawned: list[str] = []

    plan = plan_uninstall(platform="windows", paths=paths,
                          host=_host(spawn_detached=lambda line, env: spawned.append(line)),
                          store=TokenStore(paths.companion_dir))
    execute(plan)

    assert "%OFF" not in spawned[0] and "50" not in spawned[0]


@pytest.mark.skipif(sys.platform != "win32", reason="runs the real cmd.exe")
def test_windows_cmd_deletes_a_path_with_percent_signs(tmp_path):
    exe = _touch(tmp_path / "50%TEMP%OFF" / AUTOSTART_NAME / "ocade-companion.exe")
    paths = _paths(tmp_path, executable=exe)
    lines: list[tuple[str, dict]] = []
    plan = plan_uninstall(platform="windows", paths=paths,
                          host=_host(spawn_detached=lambda line, env: lines.append((line, dict(env)))),
                          store=TokenStore(paths.companion_dir))
    execute(plan)

    line, env = lines[0]
    subprocess.run(line.replace("ping -n 4", "ping -n 1"), shell=True, env={**os.environ, **env}, timeout=60, check=False)

    assert not exe.exists() and not exe.parent.exists()


@pytest.mark.skipif(sys.platform == "win32", reason="posix only: Windows has no catchable SIGTERM")
def test_sigterm_during_run_quits_the_companion_and_releases_the_lock(state_dir, monkeypatch):
    events: list[str] = []

    class FakeCompanion:
        def start(self) -> None:
            events.append("start")

        def wait(self) -> None:
            threading.Timer(0.1, os.kill, (os.getpid(), signal.SIGTERM)).start()
            threading.Event().wait(10)
            events.append("wait returned without a signal")

        def quit(self) -> None:
            events.append("quit")

    monkeypatch.setattr(controller, "build_companion", lambda config, directory: FakeCompanion())
    previous = signal.getsignal(signal.SIGTERM)
    try:
        with pytest.raises(SystemExit):
            main(["run", "--mode", "headless"])
    finally:
        signal.signal(signal.SIGTERM, previous)

    assert events == ["start", "quit"]  # quit() is what stops the engine through the supervisor
    assert running_pid(state_dir) is None and not (state_dir / PID_FILE).exists()


def test_a_sigterm_while_the_companion_starts_still_quits_it(state_dir, monkeypatch):
    events: list[str] = []

    class FakeCompanion:
        def start(self) -> None:
            events.append("start")
            raise SystemExit(0)  # what the SIGTERM handler raises when it arrives mid-start

        def quit(self) -> None:
            events.append("quit")

    monkeypatch.setattr(controller, "build_companion", lambda config, directory: FakeCompanion())
    previous = signal.getsignal(signal.SIGTERM)
    try:
        with pytest.raises(SystemExit):
            main(["run", "--mode", "headless"])
    finally:
        signal.signal(signal.SIGTERM, previous)

    assert events == ["start", "quit"]  # the engine may already be up; quit() is what stops it
    assert running_pid(state_dir) is None


# -- autostart, one table entry per platform ------------------------------------------------------


def test_every_platform_has_an_autostart_entry():
    assert set(AUTOSTART) == {"linux", "macos", "windows"}


def test_linux_removes_the_xdg_autostart_entry(tmp_path):
    paths = _paths(tmp_path)
    desktop = _touch(paths.xdg_config_home / "autostart" / f"{AUTOSTART_NAME}.desktop")
    other = _touch(paths.xdg_config_home / "autostart" / "someone-else.desktop")

    items = AUTOSTART["linux"](paths, _host())
    for item in items:
        item.apply()

    assert not desktop.exists() and other.exists()


def test_linux_without_an_entry_only_reports_it(tmp_path):
    items = AUTOSTART["linux"](_paths(tmp_path), _host())
    assert [item.apply for item in items] == [None]
    assert "no XDG autostart entry" in items[0].text


def test_macos_unloads_and_removes_the_launch_agent(tmp_path):
    paths = _paths(tmp_path)
    plist = _touch(paths.home / "Library" / "LaunchAgents" / f"{LAUNCH_AGENT_LABEL}.plist")
    runner = Recorder(code=5)  # not loaded: launchctl fails, the file still goes

    for item in AUTOSTART["macos"](paths, _host(runner=runner)):
        item.apply()

    assert runner.calls == [("launchctl", "bootout", "gui/501", str(plist))]
    assert not plist.exists()


def test_macos_without_a_launch_agent_runs_nothing(tmp_path):
    runner = Recorder()
    items = AUTOSTART["macos"](_paths(tmp_path), _host(runner=runner))
    assert [item.apply for item in items] == [None] and runner.calls == []


def test_windows_removes_the_run_value_and_the_startup_shortcut(tmp_path):
    paths = _paths(tmp_path)
    run_key = FakeRunKey({AUTOSTART_NAME, "SomeOtherApp"})
    shortcut = _touch(paths.appdata / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
                      / f"{AUTOSTART_NAME}.lnk")

    for item in AUTOSTART["windows"](paths, _host(run_key=lambda: run_key)):
        if item.apply is not None:
            item.apply()

    assert run_key.names == {"SomeOtherApp"}
    assert not shortcut.exists()


def test_windows_without_entries_or_appdata_only_reports(tmp_path):
    items = AUTOSTART["windows"](_paths(tmp_path, appdata=False), _host())
    assert all(item.apply is None for item in items)
    assert any("APPDATA" in item.text for item in items)


# -- the whole plan: dry run, confirmation, summary -----------------------------------------------


def test_dry_run_lists_every_action_and_changes_nothing(tmp_path, capsys):
    exe = _touch(tmp_path / "opt" / AUTOSTART_NAME / "ocade-companion")
    paths = _paths(tmp_path, executable=exe)
    store = _installed(paths)
    desktop = _touch(paths.xdg_config_home / "autostart" / f"{AUTOSTART_NAME}.desktop")

    plan = plan_uninstall(platform="linux", paths=paths, host=_host(), store=store)
    code = run_uninstall(plan, yes=False, dry_run=True, confirm=lambda _q: pytest.fail("dry run asked"))

    out = capsys.readouterr().out
    assert code == 0
    assert "dry run" in out and str(desktop) in out and str(exe) in out and "paired device token" in out
    assert desktop.exists() and exe.exists() and paths.companion_dir.exists()
    assert not (paths.companion_dir / KILL_SWITCH_FILE).exists()
    assert store.load(DEVICE_TOKEN_ACCOUNT) == "device-token-value"


def test_without_yes_and_without_a_terminal_it_refuses(tmp_path, capsys):
    paths = _paths(tmp_path)
    store = _installed(paths)
    plan = plan_uninstall(platform="linux", paths=paths, host=_host(), store=store)

    assert run_uninstall(plan, yes=False, dry_run=False, confirm=None) == 2
    assert paths.companion_dir.exists() and store.load(DEVICE_TOKEN_ACCOUNT)
    assert "--yes" in capsys.readouterr().out


def test_answering_no_changes_nothing(tmp_path):
    paths = _paths(tmp_path)
    store = _installed(paths)
    plan = plan_uninstall(platform="linux", paths=paths, host=_host(), store=store)

    assert run_uninstall(plan, yes=False, dry_run=False, confirm=lambda _q: False) == 1
    assert paths.companion_dir.exists() and store.load(DEVICE_TOKEN_ACCOUNT)


def test_a_confirmed_uninstall_removes_local_state_and_says_the_account_stays(tmp_path, capsys):
    exe = _touch(tmp_path / "opt" / AUTOSTART_NAME / "ocade-companion")
    paths = _paths(tmp_path, executable=exe)
    store = _installed(paths)
    desktop = _touch(paths.xdg_config_home / "autostart" / f"{AUTOSTART_NAME}.desktop")
    engine_state = _touch(paths.ocade_home / "config.yaml")
    questions: list[str] = []

    plan = plan_uninstall(platform="linux", paths=paths, host=_host(), store=store)
    code = run_uninstall(plan, yes=False, dry_run=False, confirm=lambda q: questions.append(q) or True)

    out = capsys.readouterr().out
    assert code == 0 and len(questions) == 1
    assert not desktop.exists() and not paths.companion_dir.exists()
    assert not exe.exists() and not exe.parent.exists()
    assert store.load(DEVICE_TOKEN_ACCOUNT) is None and store.load(ENGINE_KEY_ACCOUNT) is None
    assert engine_state.exists()  # the OCADE home belongs to the engine
    assert "stay on the server" in out and "done:" in out and "left:" in out


def test_a_package_install_is_left_with_instructions(tmp_path):
    plan = plan_uninstall(platform="linux", paths=_paths(tmp_path), host=_host(),
                          store=TokenStore(companion_dir()))
    assert any("pip uninstall ocade-companion" in item.text and item.apply is None for item in plan)


def test_a_companion_dir_that_holds_the_home_is_refused(tmp_path):
    home = tmp_path / "home"
    _touch(home / "precious.txt")
    paths = UninstallPaths(companion_dir=home, ocade_home=ocade_home(), home=home,
                           xdg_config_home=home / ".config", appdata=None, executable=None)

    report = execute(plan_uninstall(platform="linux", paths=paths, host=_host(), store=TokenStore(home)))

    assert any("refusing to remove" in line for line in report.failed)
    assert (home / "precious.txt").exists()


def test_nothing_installed_means_nothing_to_remove(tmp_path, capsys):
    plan = plan_uninstall(platform="linux", paths=_paths(tmp_path), host=_host(),
                          store=TokenStore(companion_dir()))
    assert run_uninstall(plan, yes=True, dry_run=False, confirm=None) == 0
    assert "nothing to remove" in capsys.readouterr().out


def test_an_unknown_platform_is_refused(tmp_path):
    with pytest.raises(ValueError):
        plan_uninstall(platform="beos", paths=_paths(tmp_path), host=_host(), store=TokenStore(tmp_path))


# -- the command line -----------------------------------------------------------------------------


@pytest.fixture
def isolated_autostart(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "home" / ".config"))
    monkeypatch.setenv("APPDATA", str(tmp_path / "home" / "AppData" / "Roaming"))


@pytest.mark.skipif(sys.platform != "linux", reason="the CLI picks the host's table; this checks the Linux one")
def test_cli_uninstall_yes_removes_the_companion(isolated_autostart, tmp_path, capsys):
    paths = _paths(tmp_path)
    _installed(paths)
    desktop = _touch(paths.xdg_config_home / "autostart" / f"{AUTOSTART_NAME}.desktop")

    assert main(["uninstall", "--dry-run"]) == 0
    assert desktop.exists() and paths.companion_dir.exists()
    assert main(["uninstall"]) == 2  # pytest's stdin is not a terminal and --yes was not given
    assert main(["uninstall", "--yes"]) == 0

    assert not desktop.exists() and not paths.companion_dir.exists()
    assert "stay on the server" in capsys.readouterr().out
