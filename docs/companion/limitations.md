# OCADE companion: limitations

This page describes the OCADE companion as the code in `apps/companion` stands today. It is written
for customers who install and run the companion.

How to read it:

- Statements without a tag describe behaviour the code shows.
- Statements tagged **[unverified]** have not been checked on a real machine, or they describe an
  operating-system behaviour this repository does not control. Treat them as expectations, not
  guarantees.
- `docs/companion-real-machine-tests.md` lists the tests that still need a physical or virtual
  machine before a release.
- Hosted CI (`.github/workflows/companion-matrix.yml`) runs the unit tests and a build dry run on
  Linux, Windows and macOS. It does not install on a clean machine, does not drive a desktop, and
  does not sign anything.

## 1. Installers are not code-signed

- The companion build script, `apps/companion/build.py`, has no signing or notarization step. No
  workflow in this repository signs or notarizes the companion; the header of
  `.github/workflows/companion-matrix.yml` says that signed installers and notarization are not
  covered there.
- Because of this, your operating system may warn you before the companion runs.
  - **Windows:** SmartScreen may show a "Windows protected your PC" dialog **[unverified]**.
  - **macOS:** Gatekeeper may refuse to open an app from an unidentified developer **[unverified]**.
- To proceed without bypassing operating-system security:
  1. Confirm that the file came from the official OCADE site or the official repository.
  2. Use the operating system's own prompt to run it once you have confirmed the source. The button
     names differ between Windows and macOS versions **[unverified]**.
  3. Do not turn off SmartScreen, Gatekeeper or antivirus protection, and do not run commands that
     disable them.
  4. If the operating system still refuses, stop and contact support. Do not change system security
     settings to get past the warning.

## 2. Windows execution policy

Facts from the code:

- The companion's own install step, `ocade-companion install`, runs
  `powershell -NoProfile -File scripts/install.ps1 -Channel <stable|main> -NonInteractive`
  (`apps/companion/companion/installer.py`). It carries no execution-policy override. Commit
  `007ae9bd` removed the `-ExecutionPolicy Bypass` flag that used to be there.
- On a machine whose execution policy is `Restricted`, PowerShell therefore refuses to run that
  script. The refusal is PowerShell's own error. The companion does not add a bypass.
- The one-time installer is different in form. `scripts/install.cmd` starts
  `powershell -NoProfile -Command "iex (irm https://ocade.carcc.com/install.ps1)"`. It passes no
  execution-policy flag; commit `035435ca` removed the `-ExecutionPolicy ByPass` flag that used to be
  there. The installer is fetched and run as text with `Invoke-Expression`, not saved to disk first.
  On failure it prints "Read the error above, fix the cause, and run this installer again" and waits
  for a key press. It does not suggest any execution-policy change.

Documented step for a `Restricted` machine. This is a Windows built-in that you choose to run. It is
not a command from this repository, and it has not been tested on a real machine **[unverified]**:

```
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

- It changes the policy for your Windows user only, and it does not need administrator rights.
- To undo it, run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy Restricted`.
- If your organisation manages the policy with Group Policy, the setting may be locked. Ask your IT
  team **[unverified]**.
- Prefer getting the repository checkout with `git clone`. A script downloaded as a zip may carry a
  download mark that `RemoteSigned` refuses **[unverified]**. If PowerShell refuses the script for
  that reason, get the checkout again from git. Do not remove the mark yourself.

## 3. macOS permissions

Facts from the code:

- The companion does not request, check or explain the Accessibility or Screen Recording permissions.
  No file under `apps/companion` mentions them.
- The only place they appear is `docs/companion-real-machine-tests.md`, which lists granting both on a
  clean Mac as a test step.

Where to grant them **[unverified]**: System Settings, Privacy & Security, then the Accessibility and
Screen Recording panes. The exact labels can vary by macOS version.

Open questions **[unverified]**:

- Which app needs each grant. It may be the companion, the terminal that started it, or the engine
  process that performs the action. Grant it to whichever app the desktop action fails for.
- Whether a grant survives an update of the companion. Check after each update.
- Which tasks need these permissions at all. The companion has no code of its own that reads the
  screen or types into apps; that is up to the engine's tools.

## 4. Linux notes

- **Tray.** The tray needs the `tray` extra (`pystray` and `Pillow`, from `apps/companion/pyproject.toml`)
  and a display, meaning `DISPLAY` or `WAYLAND_DISPLAY` is set (`apps/companion/companion/tray.py`,
  `tray_available`). Without them the companion falls back to the floating bar or to headless mode.
- The tray also needs a desktop tray host, such as AppIndicator or StatusNotifier **[unverified]**.
- **Secrets.** The device token and the engine key go to the desktop keyring when one is available.
  Otherwise they are written to `device-token.secret` and `engine-key.secret` in the companion
  directory, with mode 0600 (`apps/companion/companion/token_store.py`). Whether a given distribution
  takes the fallback path is **[unverified]**.
- The install step runs `bash scripts/install.sh --channel <channel> --non-interactive`
  (`apps/companion/companion/installer.py`). It has not been run on a clean Ubuntu desktop
  **[unverified]**.

## 5. Install size

**Not yet measured.** The repository holds no size figure for the companion executable, for the
engine, or for the two together. The companion depends on `httpx` and `keyring`, plus `pystray` and
`Pillow` with the tray extra. The engine is installed separately by the repository's installer, which
fetches its dependencies. Measure the installed size on a clean machine before publishing a figure.

## 6. Installing the engine

- `ocade-companion install` runs the repository's installer for the engine. Use
  `ocade-companion install --dry-run` to print the plan without running it.
- The installer is found by walking up from the companion's own source path (`_repo_root` in
  `apps/companion/companion/__main__.py`). It needs a repository checkout that contains
  `scripts/install.sh`, even on Windows. If that path is missing, the command fails with
  "installer scripts not found".
- A standalone PyInstaller executable has a different source path. From the code, it cannot run
  `install` and the engine must be installed another way **[unverified: not checked by running a built
  executable]**.
- The engine must be on `PATH` as `ocade`. `ocade-companion status` reports whether it is.
- The install step gives up after one hour (`INSTALL_TIMEOUT_SECONDS` in `installer.py`).
- The companion starts the engine with `ocade gateway run` (default `engine_argv`) and talks to it at
  `http://127.0.0.1:8642` (`apps/companion/companion/config.py`).
- **Build note for the release team.** `apps/companion/build.py` documents installing only the `build`
  extra before building. The tray needs the `tray` extra as well. A build made without it has no
  pystray or Pillow, so `tray_available()` is false and the companion runs the floating bar or headless
  mode **[unverified: not checked on a built executable]**.

## 7. Kill switch, STOP, Pause and the tray

### Controls

| Control | Where | What it does |
|---|---|---|
| Pause | tray menu, floating bar | Withholds approval answers. New tasks are still claimed and run. Held approvals wait for Resume. |
| STOP | tray menu, floating bar | Ends the active run as stopped and refuses new claims until Resume. |
| Resume | tray menu, floating bar | Clears both Pause and STOP, then sends the held approvals. |
| Take Over | tray menu | Stops the active run and marks the task `handed_over`. The companion does nothing further. What you do next is outside the companion **[unverified]**. |
| Kill switch on | tray menu; `ocade-companion kill-switch on` | Writes a `KILL_SWITCH` file in the companion directory. Refuses all tasks and approvals, and ends the active run. |
| Kill switch off | tray menu; `ocade-companion kill-switch off` | Removes that file. |
| Quit | tray menu | Stops the relay and the engine process the companion started. |

Pause, STOP and Resume have **no command-line form**. They work only from the tray or the floating bar.

### Kill switch behaviour

- The switch is a file, so it survives a restart. It stays on until you release it.
- Turning it on from the tray takes effect at once: the active run is stopped.
- Turning it on from another terminal (`kill-switch on`) is noticed by the running companion at its
  next poll if it is idle. If a run is active, the companion checks the switch only after the next
  engine event. A quiet stream can therefore delay the stop **[unverified timing]**.
- A run stopped by the kill switch stays stopped after the switch is released. Releasing it does not
  restart that run.
- The kill switch stops the companion's runs. It does not stop the engine process, which keeps running
  **[whether other clients can still reach the engine while the switch is on is unverified]**.
- A task refused by the kill switch is reported as denied, and a denied task counts as finished for
  the tray (see below).

### Tray modes

The default is `auto-hide`. Set it with `ocade-companion tray-mode auto-hide|always-on`, or with the
tray entry "Keep tray visible". A change takes effect on the next tray refresh, about two seconds,
with no restart.

- **auto-hide (default).** The icon is shown from launch. When a task ends, the icon leaves the tray.
  It comes back when the next task starts. A task that starts and ends between two refreshes still
  hides the icon, because the finished count has moved.
- **always-on.** The icon stays visible whatever has run.
- **Consequence of auto-hide.** While the icon is hidden, the tray menu is out of reach. That includes
  the kill switch, its release, Quit and "Keep tray visible". Use the command line instead:
  `ocade-companion kill-switch on`, `ocade-companion kill-switch off` or
  `ocade-companion tray-mode always-on`. Quit has no command-line form; stop the `run` process from its
  own terminal or with your operating system's tools **[unverified]**.
- Hiding the icon does not stop the companion. The relay keeps running in the background.
- The icon colour shows the state: green when running, amber when paused, red when stopped, purple
  when the kill switch is on.

### Floating bar and headless mode

- **Floating bar** (used when there is no tray but a display and tkinter exist): Pause, Resume, STOP
  and Quit. It has no kill switch button. Use `ocade-companion kill-switch on` from another terminal.
- **Headless** (`ocade-companion run --mode headless`, or `auto` with neither a tray nor a display):
  there is no on-screen control. Use the kill switch and tray-mode commands only. Pause, STOP and
  Resume are not available.

## 8. What the companion can and cannot do

**It can:**

- Pair with the website using a 6-digit code, once the Supabase keys are in `config.json`.
- Take queued tasks, but only those whose capability is on its allowlist. The default allowlist is
  `chat.run`, set by the `capabilities` key in `config.json`.
- Run one task at a time on the local engine, and show its progress: tool names and short engine
  messages, each clipped to 200 characters.
- Answer an approval request with `once` or `deny`.
- Report each task as completed, failed, denied, stopped or handed over. The result or error is
  clipped to 500 characters, and registered secrets are removed from it and from the log.
- Store the device token and the engine key in the operating system keyring, or in a 0600 file when
  no keyring is available.
- Open the website configured as `website_url` in the default browser.

**It cannot:**

- Grant an approval for the session or permanently. Approvals are `once` or `deny` only, and the code
  has no other choice.
- Run a task whose capability is not on the allowlist.
- Run any task while the kill switch is on.
- Run two tasks at once. A new task is claimed only after the current one ends.
- Pause new tasks. Pause withholds approvals only. Use STOP to refuse new claims.
- Start at login. The code has no autostart or login item **[unverified: no such code exists to test]**.
- Uninstall itself. There is no uninstall command **[unverified: the real-machine test for leftover
  services and tray entries has not been run]**.
- Control the desktop, read the screen or type into applications. The companion has no code for those
  actions. What the engine's own tools can do on the machine is outside this page **[unverified]**.

## 9. Offline and internet requirements

- **Default configuration.** `task_backend` is `local` by default, so the companion reads tasks from
  `tasks.json` in its directory. A fresh install does not contact the website until `config.json` has
  the Supabase keys, a `task_backend` of `supabase`, and the machine is paired.
- **Website queue (`supabase`).** Pairing and every poll, claim and report need internet access to the
  configured Supabase project. While the network is down, the relay retries, doubling its delay from 1 second up to
  60 seconds (`apps/companion/companion/backoff.py`). It does not keep its own queue of results. How a dropped network affects a task that is already running
  is **[unverified]**; see section 10.
- **Engine.** The companion reaches the engine over the loopback address. The engine's own model
  access needs internet unless it is configured otherwise. That configuration is outside this page
  **[unverified]**.
- **Installer.** `ocade-companion install` needs internet access to fetch the engine and its
  dependencies.
- **Website button.** It opens a browser, so it needs a desktop session.

## 10. Not verified on real machines

Everything in this list is **[unverified]**. Each item has a corresponding test in
`docs/companion-real-machine-tests.md`, or is a gap the code does not cover.

- Installing on a clean Windows 11 machine with no Python, using the one-time installer.
- Windows SmartScreen and macOS Gatekeeper prompts, and the button labels they show.
- The execution-policy step in section 2, on a `Restricted` machine.
- Installing on a clean macOS machine, granting Accessibility and Screen Recording, and which app needs
  each grant.
- Installing on a clean Ubuntu desktop with a tray host.
- Whether a built executable includes the tray, and whether it can run `install`.
- Pairing with a live website account using a 6-digit code.
- A task that opens a desktop application and types into it.
- Pressing STOP during a running task, and confirming that the engine halts.
- The kill switch from the command line during an active run, and how long the stop takes.
- Take Over, and that the agent yields control. The code only stops the run and marks it handed over.
- Disconnecting the network mid-task, and the reconnection and task recovery that follow.
- Updating to a newer build, and whether a running task survives or is recorded as recovered.
- Uninstalling, and confirming that no service or tray entry remains.
- The installed size of the companion, the engine, and both together. **Not yet measured.**
