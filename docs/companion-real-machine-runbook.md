# Companion real-machine runbook

Hosted CI cannot run these ten checks. A tester runs them by hand on a physical or virtual machine
before a companion release. The check list is in `docs/companion-real-machine-tests.md`; each check
below keeps that list's order and has the same number (CRM-01 is the first bullet, CRM-10 the last).

## Before you start

- **Build under test.** Use the companion build for the release, or `apps/companion/build.py` output
  under `apps/companion/dist/`. Write its name and checksum (`sha256sum` or `certutil -hashfile`) in
  the evidence folder for the run.
- **Companion state.** The companion keeps its state in `$OCADE_HOME/companion/` (default
  `~/.ocade/companion/`; on Windows `%USERPROFILE%\.ocade\companion\`). Its log is `companion.log` in
  that folder. The log is created by the first `ocade-companion run`, so a check that only runs
  `status` may have no log file; note that in the evidence.
- **Evidence folder.** For every check, create `evidence/<build>/<platform>/<CRM-id>/`. Put each
  screenshot in it with the name given in the check (for example `CRM-04-website-paired.png`). Copy
  `companion.log` into it. Save the exit code of the last command you ran in `exit-code.txt`.
  Never copy the device token file or paste a token or pairing code into evidence.
- **Platform names.** Use `windows-11`, `macos-<major>` (for example `macos-14`) or `ubuntu-<version>`
  (for example `ubuntu-24.04`). The platform must name the machine you actually used.
- **Recording a result.** After each check, append its result with the script. A NOT RUN result needs a
  reason. A FAIL may carry one.

```
python scripts/ci/record_real_machine_result.py --check-id CRM-04 --platform ubuntu-24.04 \
    --tester "<your name>" --result PASS --evidence-path evidence/<build>/ubuntu-24.04/CRM-04
python scripts/ci/record_real_machine_result.py --check-id CRM-09 --platform windows-11 \
    --tester "<your name>" --result "NOT RUN" --evidence-path evidence/<build>/windows-11/CRM-09 \
    --reason "no newer companion build exists yet"
```

The script appends one JSON line per run to `docs/companion-real-machine-results.jsonl`. A re-run
appends another line, so the latest line for a check ID is its current result.

Each check ends with a result line. Tick one box and fill the reason if the box is NOT RUN or FAIL.

---

## CRM-01 Install on a clean Windows 11 machine (no Python)

**Covers:** install from the one-time installer on a clean Windows 11 machine with no Python installed.

**Preconditions:** a Windows 11 machine or VM with no Python on `PATH`. The release installer
(`install.cmd` with `install.ps1` beside it) is copied onto the machine.

**Steps:**

1. Open Command Prompt and run `where python` and `where py`. Save the output to `precheck.txt`.
2. Run `install.cmd` (double-click it, or run it from Command Prompt). Accept the defaults (stable channel).
3. Open a new Command Prompt and run `ocade-companion status`. Save the output to `CRM-01-status.txt`.
4. Run `echo %ERRORLEVEL%` straight after the installer finishes and save the number to `exit-code.txt`.

**Expected result:**

- Step 1 reports that neither `python` nor `py` is found.
- The installer finishes with exit code 0 and does not ask you to install Python first.
- `ocade-companion status` prints `paired: no`, `kill switch: off` and `engine on PATH: yes`.

**Evidence:** `precheck.txt`, `CRM-01-installer-done.png`, `CRM-01-status.txt`, `exit-code.txt`.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-02 Install on a clean macOS machine and grant Accessibility and Screen Recording

**Covers:** install on a clean macOS machine, then grant Accessibility and Screen Recording.

**Preconditions:** a macOS machine or VM with no OCADE or companion install, and neither permission
already granted to the companion. This build does not check these two permissions in code, so the
grant is verified only from the System Settings screens.

**Steps:**

1. Run `command -v ocade ocade-companion`. Expect no output. Save it to `precheck.txt`.
2. Run the release installer: `bash install.sh --channel stable --non-interactive`. Save its output to
   `CRM-02-installer.txt`, then save the exit code to `exit-code.txt`.
3. In System Settings, open Privacy & Security, then Accessibility. Enable the companion for it.
   Take a screenshot to `CRM-02-accessibility.png`.
4. In the same place, open Screen Recording, enable the companion, and take a screenshot to
   `CRM-02-screen-recording.png`.
5. Run `ocade-companion run --mode tray`. Take a screenshot of the menu bar to `CRM-02-menubar.png`.
6. Use the tray menu's Quit entry.

**Expected result:**

- The installer exits 0.
- Both permission panes show the companion enabled.
- The OCADE icon appears in the menu bar and the run stays up until you choose Quit.
- After Quit, `pgrep -x ocade-companion` prints nothing.

**Evidence:** `precheck.txt`, `CRM-02-installer.txt`, `CRM-02-accessibility.png`,
`CRM-02-screen-recording.png`, `CRM-02-menubar.png`, `exit-code.txt`, `companion.log`.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-03 Run the companion with an Ubuntu desktop tray host

**Covers:** install on a clean Ubuntu desktop with a tray host (AppIndicator or StatusNotifier).

**Preconditions:** an Ubuntu desktop with a tray host running. On GNOME, the AppIndicator extension
must be enabled. On KDE or another StatusNotifier desktop, note which host is in use instead.

**Steps:**

1. Run the release installer: `bash install.sh --channel stable --non-interactive`. Save the output to
   `CRM-03-installer.txt` and the exit code to `exit-code.txt`.
2. Run `gnome-extensions list --enabled > CRM-03-extensions.txt` (on another desktop, write the host
   name into the file instead).
3. Run `ocade-companion run --mode tray`. The explicit `tray` mode fails loudly when no tray host is
   usable, so a clean start means the host works.
4. Take a screenshot of the top bar with the OCADE icon to `CRM-03-tray.png`. Open the icon's menu and
   take a screenshot to `CRM-03-menu.png`.
5. Confirm that the menu lists the status line, Pause, Resume, STOP, Take Over, Open website and Quit.
6. Choose Quit.

**Expected result:**

- The installer exits 0.
- `run --mode tray` starts without a "tray unavailable" error.
- The icon is in the top bar and the menu shows the entries listed in step 5.
- The run ends cleanly after Quit.

**Evidence:** `CRM-03-installer.txt`, `CRM-03-extensions.txt`, `CRM-03-tray.png`, `CRM-03-menu.png`,
`exit-code.txt`, `companion.log`.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-04 Pair with a live website account using a six-digit code

**Covers:** pair the companion with a live website account using a six-digit code.

**Preconditions:** a live website account and a companion that is not yet paired (CRM-01 to CRM-03
leave it unpaired).

**Known gap to record, not to work around:** the website's Connect computer page says the companion
"shows a six-digit pairing code". This build's companion does not display one. It prompts for a code
(`ocade-companion pair`), and that code has to come from the website. If the page and the companion
disagree, record FAIL and quote both in the reason.

**Steps:**

1. Run `ocade-companion status`. Expect `paired: no`. Save the output to `CRM-04-status-before.txt`.
2. Get a six-digit code for this computer from the website's Connect computer page.
3. Run `ocade-companion pair --name "<computer name>"`, then enter the code at the prompt. Save the
   terminal output to `CRM-04-pair-output.txt` and the exit code to `exit-code.txt`.
4. Run `ocade-companion status`. Save the output to `CRM-04-status-after.txt`.
5. Take a screenshot of the website showing the computer as connected to `CRM-04-website-paired.png`.
6. Count the lines in `companion.log` that contain the pairing code or the device token. Record the
   count only; do not record the values. Expect 0.

**Expected result:**

- `pair` prints `paired; the device token is stored in the ...` and exits 0.
- `status` prints `paired: yes` afterwards.
- The website shows the computer as connected.
- The log has no line containing the pairing code or the token.

**Evidence:** `CRM-04-status-before.txt`, `CRM-04-pair-output.txt`, `CRM-04-status-after.txt`,
`CRM-04-website-paired.png`, `exit-code.txt`, `companion.log`, and the log-match count in the notes.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-05 Run a task that opens a desktop application and types into it

**Covers:** run a task that opens a desktop application and types into it.

**Preconditions:** CRM-04 passed. A text editor is installed (Notepad on Windows, TextEdit on macOS,
gedit on Ubuntu). `ocade-companion status` reports `engine on PATH: yes`.

**Steps:**

1. Run `ocade-companion run --mode tray` and leave it running.
2. On the website, start a task with this instruction: "Open the text editor and type the text
   `OCADE real-machine check 05`." Note the task ID.
3. Watch the editor open and the text appear. Take a screenshot to `CRM-05-app-typed.png`.
4. Wait for the website to show the task as complete. Take a screenshot to `CRM-05-website-task.png`.
5. Save the task ID to `task-id.txt`. Choose Quit in the tray menu. Save the exit code to `exit-code.txt`.

**Expected result:**

- The editor opens and contains exactly `OCADE real-machine check 05`.
- The website shows the task as completed.
- The run exits 0 when you quit.

**Evidence:** `CRM-05-app-typed.png`, `CRM-05-website-task.png`, `task-id.txt`, `exit-code.txt`,
`companion.log`.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-06 Press STOP during a running task and confirm the engine halts

**Covers:** press STOP during a running task, then confirm the engine halts.

**Preconditions:** CRM-05 passed. The companion is running in tray mode.

**Steps:**

1. Start a task that types for a while, for example: "Open the text editor and type the numbers 1 to
   500, one per line."
2. When typing is visible, take a screenshot to `CRM-06-running.png`.
3. Record the engine processes with `pgrep -l -x ocade` (macOS and Ubuntu) or
   `tasklist /FI "IMAGENAME eq ocade.exe"` (Windows). Save to `before-stop.txt`.
4. Click STOP in the tray menu, or the STOP button in the floating bar.
5. Wait 15 seconds. Take a screenshot to `CRM-06-stopped.png`. Record the engine processes again to
   `after-stop.txt`. Check the website's task status.

**Expected result:**

- Typing stops within 15 seconds and does not resume.
- The website shows the task as stopped.
- The tray status shows stopped (the icon uses the stopped colour).
- `companion.log` has a stop entry for the run.

**Evidence:** `CRM-06-running.png`, `CRM-06-stopped.png`, `before-stop.txt`, `after-stop.txt`,
`exit-code.txt`, `companion.log`.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-07 Use Take Over and confirm the agent yields control

**Covers:** use Take Over, then confirm the agent yields control.

**Preconditions:** the companion is running and a long task is active (as in CRM-06).

**Steps:**

1. Start the long task. Wait until the tray's Take Over entry is enabled, which means a task is active.
2. Choose Take Over in the tray menu.
3. Click into the editor and type `TAKEOVER-TESTER`. Take a screenshot to `CRM-07-takeover.png`.
4. Wait 15 seconds. Confirm that the agent stops typing and does not overwrite your text.
5. Check the website. The task should show as handed over. Take a screenshot to `CRM-07-website.png`.

**Expected result:**

- After Take Over, the agent's typing stops and your text is kept.
- The website shows the task as handed over, not completed or stopped.
- `companion.log` records the Take Over for that task.

**Evidence:** `CRM-07-takeover.png`, `CRM-07-website.png`, `exit-code.txt`, `companion.log`.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-08 Disconnect the network mid-task and confirm reconnection and recovery

**Covers:** disconnect the network mid-task, then confirm reconnection and task recovery.

**Preconditions:** the companion is running and a long task is active.

**Steps:**

1. Start the long task. Confirm it is typing.
2. Turn the network off (unplug the cable, or turn Wi-Fi off) for about 60 seconds. Take a screenshot
   to `CRM-08-offline.png`.
3. Turn the network back on. Wait up to five minutes for the companion to reconnect. Take a screenshot
   to `CRM-08-reconnected.png`.
4. Check the website for the task's final status and note it in the evidence.
5. Choose Quit. Save the exit code to `exit-code.txt`.

**Expected result:**

- While offline, `companion.log` shows the connection failure and retry attempts with back-off.
- After the network returns, the companion reconnects without a restart.
- The task ends in one of these states, and the evidence says which:
  - completed, or
  - failed with the reason "engine lost the run" after the relay's retries (the relay gives up after
    five attempts).

  Any other outcome is a FAIL. The build has no `recovered` status, so do not record one.

**Evidence:** `CRM-08-offline.png`, `CRM-08-reconnected.png`, `exit-code.txt`, `companion.log`, and the
final task status in the notes.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-09 Update to a newer companion build during a running task

**Covers:** update to a newer companion build, then confirm the running task survives or is recorded
as failed with a reason.

**Preconditions:** a newer companion build than the one under test is available. This build has no
in-app updater, so the update is done by running the newer release installer over the existing
install. `ocade-companion install` updates the engine only, not the companion, and does not count for
this check. If no newer build exists, record NOT RUN.

**Steps:**

1. Install the current build and pair it (CRM-01 and CRM-04 are the model). Save its checksum to
   `build-old.sha256`.
2. Start a long task (as in CRM-06).
3. While the task is typing, run the newer release installer. Save its output to `CRM-09-update.txt`.
4. Save the new build's checksum to `build-new.sha256`. Run `ocade-companion run --mode tray` and let
   the task finish or fail. Take a screenshot of the website to `CRM-09-website.png`.

**Expected result:**

- The old and new checksums differ.
- The task ends completed, or is re-claimed and then completed.
- If it ends failed, the website and `companion.log` give the reason. A task that disappears without a
  status is a FAIL.

**Evidence:** `build-old.sha256`, `build-new.sha256`, `CRM-09-update.txt`, `CRM-09-website.png`,
`exit-code.txt`, `companion.log` from both runs.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________

---

## CRM-10 Uninstall and confirm no OCADE service or tray entry remains

**Covers:** uninstall, then confirm no OCADE service or tray entry remains.

**Known gap to record, not to work around:** this build ships no uninstaller (no uninstall step in
`apps/companion` or `scripts/install.*`) and registers no autostart or service entry. If the release
under test ships no uninstaller, record NOT RUN with that reason. Do not remove files by hand and count
it as a pass.

**Preconditions:** the companion is installed and paired, and the release ships an uninstaller.

**Steps:**

1. Before uninstalling, save the state to `before.txt`:
   - processes: `pgrep -l -x ocade-companion` (or `tasklist /FI "IMAGENAME eq ocade-companion.exe"`);
   - tray: take a screenshot of the tray to `CRM-10-tray-before.png`;
   - autostart: Windows Task Scheduler and the Startup folder, macOS `~/Library/LaunchAgents` and
     Login Items, Ubuntu `~/.config/autostart` and `systemctl --user list-unit-files`.
2. Run the release's uninstaller. Save its output to `CRM-10-uninstall.txt` and the exit code to
   `exit-code.txt`.
3. Repeat step 1 and save the result to `after.txt`. Take a screenshot of the tray to
   `CRM-10-tray-after.png`.
4. Note which files remain under `$OCADE_HOME/companion/`. Whether state is kept is the uninstaller's
   documented choice, so record what the documentation says.

**Expected result:**

- The uninstaller exits 0.
- `after.txt` shows no `ocade-companion` process, no OCADE tray icon and no autostart or service entry.

**Evidence:** `before.txt`, `after.txt`, `CRM-10-uninstall.txt`, `CRM-10-tray-before.png`,
`CRM-10-tray-after.png`, `exit-code.txt`.

- [ ] Result: PASS  [ ] FAIL  [ ] NOT RUN   Reason (FAIL or NOT RUN): ______________________
