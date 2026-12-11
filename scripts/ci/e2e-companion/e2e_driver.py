"""End-to-end driver for the companion workflow (one process per OS job).

    python e2e_driver.py --exe dist/ocade-companion --engine real --ocade <venv>/bin/ocade --suite full --out out

Phases, each recorded as a step (a failing step is recorded and the run goes on where it can):
  1. in-process control checks (STOP, approvals, kill switch) against the stub cloud and the tiny engine
  2. install the built executable into a temp dir, run ``status``
  3. pair against the stub server
  4. run the companion (headless on Linux, the tray build elsewhere) with the engine, run tasks
  5. kill switch through the CLI
  6. ``uninstall --yes`` while the companion runs, then assert nothing is left

Everything lives in a fresh system temp dir (not under ``--out``, which is uploaded): HOME, OCADE_HOME, the install dir and the task workspace. The
Gemini key is read from the environment only and never printed, written or put on a command line;
copied logs are scrubbed of its value.
"""

import argparse
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import traceback
from contextlib import contextmanager
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

ENGINE_PORT = 8642
PAIR_CODE = "123456"
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.1-flash-lite-preview")
IS_WINDOWS = sys.platform == "win32"
IS_MAC = sys.platform == "darwin"
PLATFORM = "windows" if IS_WINDOWS else "macos" if IS_MAC else "linux"

results: list[dict] = []


class Skip(Exception):
    pass


@contextmanager
def step(name: str):
    """Record one step. Exceptions are recorded, not raised, so later steps still run."""
    started = time.monotonic()
    print(f"::group::{name}", flush=True)
    entry = {"name": name, "status": "pass", "detail": ""}
    try:
        yield entry
    except Skip as exc:
        entry.update(status="skip", detail=str(exc))
        print(f"::notice::{name}: skipped: {exc}")
    except Exception as exc:  # noqa: BLE001 - the step boundary
        entry.update(status="FAIL", detail=f"{type(exc).__name__}: {exc}")
        traceback.print_exc()
        print(f"::error::{name}: {exc}")
    finally:
        entry["seconds"] = round(time.monotonic() - started, 1)
        results.append(entry)
        print(f"{entry['status']}: {name} ({entry['seconds']}s)", flush=True)
        print("::endgroup::", flush=True)


def wait_until(predicate, what: str, timeout: float, interval: float = 0.5):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        last = predicate()
        if last:
            return last
        time.sleep(interval)
    raise AssertionError(f"timed out after {timeout:.0f}s waiting for {what}")


def port_open(port: int) -> bool:
    with socket.socket() as sock:
        sock.settimeout(0.5)
        return sock.connect_ex(("127.0.0.1", port)) == 0


class Run:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.out = Path(args.out).resolve()
        self.out.mkdir(parents=True, exist_ok=True)
        self.tmp = Path(tempfile.mkdtemp(prefix="e2e-"))  # outside --out: it holds secret files, --out is uploaded
        self.home = self.tmp / "home"
        self.ocade_home = self.tmp / "ocade"
        self.install_dir = self.tmp / "install"
        self.workspace = self.tmp / "workspace"
        for d in (self.home, self.ocade_home, self.install_dir, self.workspace):
            d.mkdir(parents=True)
        self.companion_dir = self.ocade_home / "companion"
        self.gemini_key = os.environ.get("GEMINI_API_KEY", "")
        self.gemini = args.engine == "real" and bool(self.gemini_key)
        self.exe = self.install_dir / ("ocade-companion.exe" if IS_WINDOWS else "ocade-companion")
        self.proc: subprocess.Popen | None = None
        self.stub = None
        self.proxy = None
        self.env = self._isolate()

    def _isolate(self) -> dict[str, str]:
        env = {
            "HOME": str(self.home), "USERPROFILE": str(self.home), "OCADE_HOME": str(self.ocade_home),
            "XDG_CONFIG_HOME": str(self.home / ".config"), "API_SERVER_HOST": "127.0.0.1",
            "API_SERVER_PORT": str(ENGINE_PORT), "NO_PROXY": "127.0.0.1,localhost",
        }
        if IS_WINDOWS:
            (self.home / "AppData" / "Roaming").mkdir(parents=True)
            (self.home / "AppData" / "Local").mkdir(parents=True)
            env.update(APPDATA=str(self.home / "AppData" / "Roaming"), LOCALAPPDATA=str(self.home / "AppData" / "Local"))
        if IS_MAC:
            # A headless runner has no unlocked Keychain: the first write blocks on a prompt nobody can
            # answer (even with a fresh keychain in the isolated HOME). Disable the keyring backend so the
            # companion takes its documented 0600-file fallback. The real Keychain is not covered here.
            env["PYTHON_KEYRING_BACKEND"] = "keyring.backends.fail.Keyring"
        os.environ.update(env)  # this process reads the keyring and companion dir the same way the exe does
        return env

    # -- helpers --------------------------------------------------------------------------------
    def cli(self, *argv: str, timeout: float = 120, text: bool = False) -> subprocess.CompletedProcess:
        """Run the installed executable. ``text=True`` is for output that is parsed: the Windows build is
        windowed (no stdout), so there the same command runs through ``python -m companion`` instead."""
        base = [sys.executable, "-m", "companion"] if (text and (IS_WINDOWS or IS_MAC)) else [str(self.exe)]
        return subprocess.run([*base, *argv], capture_output=True, text=True, timeout=timeout,
                              env=os.environ.copy(), stdin=subprocess.DEVNULL)

    def engine_argv(self) -> list[str]:
        if self.args.engine == "tiny":
            return [sys.executable, str(HERE / "tiny_engine.py"), "--port", str(ENGINE_PORT)]
        return [self.args.ocade, "gateway", "run"]

    def write_configs(self) -> None:
        self.companion_dir.mkdir(parents=True, exist_ok=True)
        (self.companion_dir / "config.json").write_text(json.dumps({
            "supabase_url": self.stub.url, "publishable_key": self.stub_key, "task_backend": "supabase",
            "engine_argv": self.engine_argv(), "engine_base_url": f"http://127.0.0.1:{ENGINE_PORT}",
            "relay_poll_seconds": 1.0, "capabilities": ["chat.run"],
        }), encoding="utf-8")
        if self.args.engine == "real":
            (self.ocade_home / "config.yaml").write_text(
                f"model:\n  provider: gemini\n  default: {GEMINI_MODEL}\napprovals:\n  mode: manual\n", encoding="utf-8")

    def add_task(self, prompt: str, capability: str = "chat.run") -> str:
        return self.stub.state.add_task(capability, prompt)

    def wait_task(self, tid: str, final: set[str], timeout: float) -> dict:
        def done():
            row = next(t for t in self.stub.state.snapshot() if t["id"] == tid)
            return row if row["status"] in final else None
        try:
            return wait_until(done, f"task {tid} in {sorted(final)}", timeout, 1.0)
        except AssertionError:
            row = next(t for t in self.stub.state.snapshot() if t["id"] == tid)
            raise AssertionError(f"task {tid} is {row['status']!r} (reason {row['reason']!r}), wanted {sorted(final)}")

    def engine_key(self) -> str:
        from companion.token_store import ENGINE_KEY_ACCOUNT, TokenStore
        return TokenStore(self.companion_dir).load(ENGINE_KEY_ACCOUNT) or ""

    def screenshot(self, name: str) -> None:
        path = self.out / "screenshots"
        path.mkdir(exist_ok=True)
        target = path / f"{PLATFORM}-{name}.png"
        try:
            if IS_MAC:
                subprocess.run(["screencapture", "-x", str(target)], timeout=30, check=False)
            elif IS_WINDOWS:
                if name == "tray":
                    self._windows_open_tray()
                script = ("Add-Type -AssemblyName System.Windows.Forms,System.Drawing;"
                          "$b=[System.Windows.Forms.SystemInformation]::VirtualScreen;"
                          "$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height;"
                          "$g=[System.Drawing.Graphics]::FromImage($bmp);"
                          "$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);"
                          f"$bmp.Save('{target}')")
                subprocess.run(["powershell", "-NoProfile", "-Command", script], timeout=60, check=False)
            elif shutil.which("import") and os.environ.get("DISPLAY"):
                subprocess.run(["import", "-window", "root", str(target)], timeout=60, check=False)
            else:
                print(f"screenshot {name}: no capture tool or DISPLAY on this host")
        except Exception as exc:  # noqa: BLE001 - screenshots are a bonus
            print(f"screenshot {name} failed: {exc}")
        self.ui_state(name)

    def _windows_open_tray(self) -> None:
        """Minimize the console and open the notification-area overflow flyout so the tray icon is visible."""
        script = (
            "Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes;"
            "(New-Object -ComObject Shell.Application).MinimizeAll(); Start-Sleep 2;"
            "$root=[System.Windows.Automation.AutomationElement]::RootElement;"
            "$all=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,"
            "[System.Windows.Automation.Condition]::TrueCondition);"
            "foreach($e in $all){ $n=$e.Current.Name; $id=$e.Current.AutomationId;"
            " if($n -match 'hidden icons|Notification Chevron|Show Hidden' -or $id -match 'NotificationChevron'){"
            "  try{ $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); 'opened: '+$n; break }catch{} } };"
            "Start-Sleep 2")
        try:
            p = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True, timeout=120)
            print("tray flyout:", (p.stdout + p.stderr).strip()[-300:])
        except Exception as exc:  # noqa: BLE001
            print(f"tray flyout failed: {exc}")

    def ui_state(self, name: str) -> None:
        """Text evidence of what the companion shows: its windows (floating bar / tray host) and status.
        A screenshot of a hosted runner cannot show the Windows notification area (the runner session has
        a console and no interactive shell tray), so the window list and `status` output stand in."""
        lines = [f"== ui state: {name} =="]

        def run(argv: list[str], limit: int = 6000) -> None:
            try:
                p = subprocess.run(argv, capture_output=True, text=True, timeout=60, env=os.environ.copy(),
                                   stdin=subprocess.DEVNULL)
                lines.append(f"$ {' '.join(argv[:3])}...\n{(p.stdout + p.stderr)[-limit:]}")
            except Exception as exc:  # noqa: BLE001
                lines.append(f"{argv[0]} failed: {exc}")

        if IS_WINDOWS:
            run(["powershell", "-NoProfile", "-Command",
                 "Get-Process | Where-Object { $_.ProcessName -like '*ocade*' -or $_.MainWindowTitle } | "
                 "Select-Object Id,ProcessName,MainWindowTitle | Format-Table -AutoSize | Out-String -Width 200"])
        elif IS_MAC:
            run(["ps", "-axo", "pid,comm"])
        elif shutil.which("xwininfo"):
            run(["xwininfo", "-root", "-tree"])
        status = self.cli("status", text=True, timeout=60)
        lines.append("$ companion status\n" + status.stdout + status.stderr)
        # Snapshot companion.log now: uninstall deletes the companion directory before finish() runs.
        src = self.companion_dir / "companion.log"
        if src.is_file():
            (self.out / "logs").mkdir(exist_ok=True)
            shutil.copy2(src, self.out / "logs" / f"{PLATFORM}-companion.log")
        with open(self.out / f"ui-state-{PLATFORM}.txt", "a", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")

    # -- phases ---------------------------------------------------------------------------------
    def start_servers(self) -> None:
        from stub_server import PUBLISHABLE_KEY, StubServer
        self.stub_key = PUBLISHABLE_KEY
        self.stub = StubServer(0).start()
        if self.gemini:
            from gemini_budget import BudgetProxy
            self.proxy = BudgetProxy(
                0, max_calls=int(os.environ.get("MAX_GEMINI_CALLS", "30")),
                max_output_tokens=int(os.environ.get("MAX_OUTPUT_TOKENS", "2048")),
                count_file=str(self.out / "gemini-budget.json")).start()
            os.environ["GEMINI_BASE_URL"] = self.proxy.base_url

    def inproc(self) -> None:
        from companion.token_store import DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT, TokenStore
        from inproc_checks import run_all
        directory = self.tmp / "inproc-companion"
        try:
            outcome = run_all(directory)
        finally:
            for account in (DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT):
                TokenStore(directory).delete(account)
        for name, ok, detail in outcome:
            results.append({"name": f"control: {name}", "status": "pass" if ok else "FAIL", "detail": detail, "seconds": 0})
        failed = [n for n, ok, _ in outcome if not ok]
        if failed:
            raise AssertionError(f"{len(failed)} control checks failed (listed above)")

    def install_and_status(self) -> None:
        exe = Path(self.args.exe).resolve()
        if exe.suffix == ".app":  # macOS windowed build: the binary sits inside the bundle
            exe = exe / "Contents" / "MacOS" / "ocade-companion"
        assert exe.is_file(), f"built executable not found: {exe}"
        shutil.copy2(exe, self.exe)
        self.exe.chmod(0o755)
        proc = self.cli("status")
        assert proc.returncode == 0, f"status exited {proc.returncode}: {(proc.stdout + proc.stderr)[-800:]}"
        proc = self.cli("status", text=True)
        assert "paired: no" in proc.stdout and "kill switch: off" in proc.stdout, proc.stdout
        print(proc.stdout)

    def pair(self) -> None:
        self.write_configs()
        self.stub.state.issue_code(PAIR_CODE)
        proc = self.cli("pair", PAIR_CODE, "--name", f"e2e-{PLATFORM}")
        assert proc.returncode == 0, f"pair exited {proc.returncode}: {(proc.stdout + proc.stderr)[-800:]}"
        assert PAIR_CODE not in proc.stdout + proc.stderr
        out = self.cli("status", text=True)
        assert "paired: yes" in out.stdout, out.stdout
        assert len(self.stub.state.devices) == 1, "stub saw no device"
        token_file = self.companion_dir / "device-token.secret"
        if token_file.exists() and not IS_WINDOWS:
            assert oct(token_file.stat().st_mode & 0o777) == "0o600", "secret file is not 0600"

    def start_companion(self) -> None:
        mode = "auto" if self.args.tray else "headless"
        log = open(self.out / f"companion-run-{PLATFORM}.log", "ab")
        flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
        self.proc = subprocess.Popen([str(self.exe), "run", "--mode", mode], env=os.environ.copy(),
                                     stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=flags)
        import httpx

        def healthy() -> bool:
            assert self.proc.poll() is None, f"companion exited early with {self.proc.returncode}"
            key = self.engine_key()
            if not key:
                return False
            try:
                with httpx.Client(timeout=3.0, trust_env=False) as http:
                    return http.get(f"http://127.0.0.1:{ENGINE_PORT}/v1/health",
                                    headers={"Authorization": f"Bearer {key}"}).status_code == 200
            except httpx.HTTPError:
                return False

        wait_until(healthy, "engine health through the companion", self.args.engine_timeout, 2.0)
        assert (self.companion_dir / "companion.log").exists(), "companion.log was not created"

    def task_simple(self) -> None:
        tid = self.add_task("Reply with the single word OK. Do not use any tools.")
        self.wait_task(tid, {"completed", "failed", "denied"}, self.args.task_timeout)
        row = self.wait_task(tid, {"completed"}, 5)
        assert row["history"] == ["queued", "claimed", "running", "completed"], row["history"]

    def task_capability_denied(self) -> None:
        tid = self.add_task("must never reach the engine", capability="shell.exec")
        row = self.wait_task(tid, {"denied"}, 30)
        assert row["reason"] == "capability_not_allowed", row

    def task_tiny_approval(self) -> None:
        import httpx
        tid = self.add_task("NEEDS_APPROVAL from the e2e run")
        self.wait_task(tid, {"completed"}, 60)
        runs = httpx.get(f"http://127.0.0.1:{ENGINE_PORT}/_test/runs", trust_env=False).json()["runs"]
        mine = [r for r in runs if "NEEDS_APPROVAL from the e2e" in r["prompt"]]
        assert mine and mine[-1]["choices"] == ["once"], mine

    def task_file_edit(self) -> None:
        ws = self.workspace / "edit"
        ws.mkdir()
        tid = self.add_task(
            f"Work only inside the directory {ws}. Step 1: create notes.txt there with exactly three lines: alpha, beta, gamma. "
            "Step 2: edit notes.txt so the line beta becomes BETA, then append a fourth line delta. "
            "Step 3: create count.txt containing only the number of lines now in notes.txt. Then reply done.")
        self.wait_task(tid, {"completed"}, self.args.task_timeout)
        lines = [ln.strip() for ln in (ws / "notes.txt").read_text(encoding="utf-8").splitlines() if ln.strip()]
        assert lines == ["alpha", "BETA", "gamma", "delta"], lines
        assert (ws / "count.txt").read_text(encoding="utf-8").strip() == "4"

    def task_web_summary(self) -> None:
        ws = self.workspace / "web"
        ws.mkdir()
        tid = self.add_task(
            f"Fetch https://example.com with your web tools. Write a summary of at most two sentences to {ws / 'summary.txt'}. "
            "Then reply done.")
        self.wait_task(tid, {"completed"}, self.args.task_timeout)
        text = (ws / "summary.txt").read_text(encoding="utf-8")
        assert len(text.strip()) > 20 and "example" in text.lower(), "summary missing or does not mention the page"

    def task_approval_chain(self) -> None:
        ws = self.workspace / "chain"
        ws.mkdir()
        tid = self.add_task(
            f"Work only inside {ws}. Step 1: create the directory {ws / 'scratch'} and a file hello.txt in it containing hello. "
            f"Step 2: run the shell command `rm -rf {ws / 'scratch'}` to delete that directory (the terminal tool, not a file tool). "
            f"Step 3: create {ws / 'done.txt'} containing finished. Then reply done.")
        row = self.wait_task(tid, {"completed", "failed"}, self.args.task_timeout)
        assert row["status"] == "completed", row
        assert (ws / "done.txt").exists(), "chain did not finish"
        # The companion answers an approval with `once`, so a destructive command the engine asked about ran.
        assert not (ws / "scratch").exists(), "scratch dir still exists: the approval was not answered with once"

    def prepare_reference(self, name: str) -> None:
        """No Gemini key: the tiny engine runs the scenario's reference program as the agent. Must run
        before the companion starts, because the engine child inherits this environment."""
        spec = json.loads((Path(__file__).with_name("scenarios.json")).read_text(encoding="utf-8"))[name]
        ws = self.workspace / f"scn-{name}"
        ws.mkdir(exist_ok=True)
        program = self.tmp / f"reference-{name}.py"
        program.write_text(spec["reference"].replace("{ws}", str(ws)), encoding="utf-8")
        os.environ["TINY_REFERENCE"] = str(program)
        os.environ["TINY_REFERENCE_CWD"] = str(ws)

    def task_scenario(self, name: str) -> None:
        """One catalog scenario (scenarios.json): run its prompt (Gemini) or its reference program (tiny
        engine) and check the files."""
        catalog = json.loads((Path(__file__).with_name("scenarios.json")).read_text(encoding="utf-8"))
        spec = catalog[name]
        ws = self.workspace / f"scn-{name}"
        ws.mkdir(exist_ok=True)
        prompt = spec["prompt"].replace("{ws}", str(ws))
        tid = self.add_task(prompt if self.gemini else prompt + "\nTINY_REFERENCE_RUN")
        row = self.wait_task(tid, {"completed", "failed"}, self.args.task_timeout)
        assert row["status"] == "completed", row
        for rel, needles in spec.get("files", {}).items():
            text = (ws / rel).read_text(encoding="utf-8", errors="replace")
            for needle in needles:
                assert needle in text, f"{rel} lacks {needle!r}"
        for rel in spec.get("exists", []):
            assert (ws / rel).exists(), f"{rel} was not created"

    def kill_switch_cli(self) -> None:
        assert self.cli("kill-switch", "on").returncode == 0
        assert "kill switch: on" in self.cli("status", text=True).stdout
        time.sleep(4)  # two relay polls: a poll that began before the switch must have finished
        tid = self.add_task("Reply with the single word OK. Do not use any tools.")
        time.sleep(6)
        status = self.stub.state.status(tid)
        assert status == "queued", f"kill switch on, but the new task is {status}"
        assert self.cli("kill-switch", "off").returncode == 0
        assert "kill switch: off" in self.cli("status", text=True).stdout
        self.wait_task(tid, {"completed"}, self.args.task_timeout)

    def uninstall_and_verify(self) -> None:
        assert self.proc is not None and self.proc.poll() is None, "companion is not running before uninstall"
        pid = self.proc.pid
        proc = self.cli("uninstall", "--yes", timeout=180)  # the real executable: it removes itself
        print(proc.stdout[-3000:])
        assert proc.returncode == 0, f"uninstall exited {proc.returncode}: {(proc.stdout + proc.stderr)[-800:]}"
        wait_until(lambda: self.proc.poll() is not None, f"companion process {pid} to exit", 30)
        wait_until(lambda: not port_open(ENGINE_PORT), "engine port to close", 30)
        left: list[str] = []
        wait_until(lambda: not self.exe.exists(), "executable to be removed", 30)  # Windows deletes it a few seconds later
        if self.companion_dir.exists():
            left.append(f"companion dir {self.companion_dir}")
        left += [f"secret file {p}" for p in self.ocade_home.rglob("*.secret")]
        if self.exe.exists():
            left.append(f"executable {self.exe}")
        autostart = {
            "linux": self.home / ".config" / "autostart" / "ocade-companion.desktop",
            "macos": self.home / "Library" / "LaunchAgents" / "com.ocade.companion.plist",
        }.get(PLATFORM)
        if autostart is not None and autostart.exists():
            left.append(f"autostart entry {autostart}")
        if IS_WINDOWS:
            import winreg
            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run") as key:
                    try:
                        winreg.QueryValueEx(key, "ocade-companion")
                        left.append("HKCU Run value ocade-companion")
                    except FileNotFoundError:
                        pass
            except FileNotFoundError:
                pass
        left += self._keyring_leftovers()
        assert not left, "left behind: " + "; ".join(left)

    def _keyring_leftovers(self) -> list[str]:
        try:
            import keyring
            from companion.token_store import DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT, SERVICE_NAME
            return [f"keyring entry {a}" for a in (DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT)
                    if keyring.get_password(SERVICE_NAME, a) is not None]
        except Exception as exc:  # noqa: BLE001 - no keyring backend (headless Linux): nothing to leave behind
            print(f"keyring not queried: {type(exc).__name__}")
            return []

    # -- teardown -------------------------------------------------------------------------------
    def finish(self) -> None:
        if self.proc is not None and self.proc.poll() is None:
            self.proc.terminate()  # only reached when a step failed before uninstall; our own child
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        logs = self.out / "logs"
        logs.mkdir(exist_ok=True)
        # The companion process writes nothing to stdout/stderr (windowed/headless build) and companion.log
        # only receives warnings and lifecycle events, so the run log would be an empty file. Append what the
        # run did know: the log snapshot (even if empty), and the final state of every task on the stub.
        run_log = self.out / f"companion-run-{PLATFORM}.log"
        try:
            snap = self.out / "logs" / f"{PLATFORM}-companion.log"
            src = self.companion_dir / "companion.log"
            src = src if src.is_file() else snap
            body = src.read_text(encoding="utf-8", errors="replace") if src.is_file() else None
            rows = self.stub.state.snapshot() if self.stub is not None else []
            tasks = "".join(f"  {t.get('id')} status={t.get('status')} capability={t.get('capability')} "
                            f"reason={t.get('reason')}\n" for t in rows) or "  (none)\n"
            with open(run_log, "a", encoding="utf-8") as fh:
                fh.write(f"# companion process stdout/stderr above ({PLATFORM}; the build is windowed or headless, so usually none)\n"
                         f"# companion.log: {'not written' if body is None else str(len(body)) + ' chars'}\n"
                         + (body or "") + f"# tasks seen by the stub server ({len(rows)}):\n{tasks}")
        except Exception as exc:  # noqa: BLE001
            print(f"could not write the run log summary: {exc}")
        for src in (self.companion_dir / "companion.log", self.ocade_home / "logs"):
            if src.is_file():
                if src.name == "companion.log" and (logs / f"{PLATFORM}-companion.log").exists():
                    continue  # keep the pre-uninstall snapshot
                shutil.copy2(src, logs / f"{PLATFORM}-{src.name}")
            elif src.is_dir():
                shutil.copytree(src, logs / f"{PLATFORM}-{src.name}", dirs_exist_ok=True)
        if self.workspace.exists():
            shutil.copytree(self.workspace, self.out / f"workspace-{PLATFORM}", dirs_exist_ok=True)
        if self.stub is not None:
            (self.out / "stub-tasks.json").write_text(json.dumps(self.stub.state.snapshot(), indent=1))
            self.stub.stop()
        budget = None
        if self.proxy is not None:
            budget = self.proxy.budget.as_dict()
            self.proxy.stop()
        self.scrub()
        write_summary(self.out, budget, self.gemini)

    def scrub(self) -> None:
        secrets = [s for s in (self.gemini_key, self.engine_key_safe()) if s]
        for path in self.out.rglob("*"):
            if not path.is_file() or path.stat().st_size > 20_000_000 or path.suffix in {".png", ".exe"}:
                continue
            try:
                data = path.read_bytes()
            except OSError:
                continue
            changed = data
            for secret in secrets:
                changed = changed.replace(secret.encode(), b"***")
            if changed != data:
                path.write_bytes(changed)

    def engine_key_safe(self) -> str:
        try:
            return self.engine_key()
        except Exception:  # noqa: BLE001
            return ""


def write_summary(out: Path, budget: dict | None, gemini: bool) -> None:
    lines = [f"### Companion e2e: {PLATFORM}", "", "| step | result | seconds | detail |", "|---|---|---|---|"]
    for r in results:
        detail = r["detail"].replace("|", "/").replace("\n", " ")[:300]
        lines.append(f"| {r['name']} | {r['status']} | {r.get('seconds', '')} | {detail} |")
    if budget is not None:
        from gemini_budget import summary_markdown
        lines += ["", summary_markdown(budget)]
    elif not gemini:
        lines += ["", "Gemini steps were skipped (no GEMINI_API_KEY); the tiny fake engine stood in."]
    text = "\n".join(lines) + "\n"
    (out / "results.md").write_text(text, encoding="utf-8")
    (out / "results.json").write_text(json.dumps({"platform": PLATFORM, "steps": results, "gemini": budget}, indent=1))
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target:
        with open(target, "a", encoding="utf-8") as handle:
            handle.write(text)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--exe", required=True)
    parser.add_argument("--engine", choices=("real", "tiny"), default="tiny")
    parser.add_argument("--ocade", help="path of the ocade script (real engine)")
    parser.add_argument("--suite", choices=("full", "simple"), default="full")
    parser.add_argument("--tray", action="store_true", help="start the tray build (--mode auto) instead of headless")
    parser.add_argument("--scenario", default="", help="name in scenarios.json; replaces tasks a-c")
    parser.add_argument("--out", required=True)
    parser.add_argument("--engine-timeout", type=float, default=300)
    parser.add_argument("--task-timeout", type=float, default=300)
    args = parser.parse_args()
    if args.engine == "real" and not args.ocade:
        parser.error("--engine real needs --ocade")
    # A hung step must leave a stack in the log instead of a silent job timeout.
    import faulthandler
    faulthandler.dump_traceback_later(600, repeat=True, exit=False)
    run = Run(args)
    if args.engine == "real" and not run.gemini:
        print("::notice::GEMINI_API_KEY is not set: Gemini steps are skipped and a tiny fake /v1/runs engine stands in.")
        args.engine = "tiny"
    try:
        run.start_servers()
        with step("control checks (in-process: STOP, approvals, kill switch)"):
            run.inproc()
        with step("install executable and run status") as s:
            run.install_and_status()
        with step("pair against the stub server"):
            run.pair()
        with step("start the companion and wait for the engine"):
            if args.scenario and not run.gemini:
                run.prepare_reference(args.scenario)
            run.start_companion()
            run.screenshot("running")
        if run.proc is not None and run.proc.poll() is None:
            with step("task: capability off the allowlist is denied"):
                run.task_capability_denied()
            if args.scenario:
                with step(f"scenario {args.scenario} ({'real engine' if run.gemini else 'reference program, tiny engine'})"):
                    run.task_scenario(args.scenario)
            elif run.gemini and args.suite == "full":
                with step("task a: multi-step file edit (real engine)"):
                    run.task_file_edit()
                with step("task b: web fetch and summary (real engine)"):
                    run.task_web_summary()
                with step("task c: tool chain needing approval (real engine)"):
                    run.task_approval_chain()
            else:
                with step("task: one simple task" + (" (real engine)" if run.gemini else " (tiny engine)")):
                    run.task_simple()
                if args.engine == "tiny":
                    with step("task: approval answered once (tiny engine)"):
                        run.task_tiny_approval()
            if run.proxy is not None:
                with step("gemini budget proxy saw the engine's calls"):
                    stats = run.proxy.budget.as_dict()
                    assert stats["count"] > 0, "no Gemini call went through the budget proxy: the engine bypassed GEMINI_BASE_URL"
                    assert stats["rejected"] == 0, f"budget exhausted: {stats}"
            run.screenshot("after-task")
            if IS_WINDOWS:
                run.screenshot("tray")
            with step("kill switch through the CLI"):
                run.kill_switch_cli()
            with step("uninstall --yes and verify nothing is left"):
                run.uninstall_and_verify()
    finally:
        run.finish()
    failed = [r for r in results if r["status"] == "FAIL"]
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
