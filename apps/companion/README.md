# OCADE companion

The companion runs on your computer and does three things: it supervises the local OCADE engine, it
pairs this machine with your OCADE account using a 6-digit code from the website, and it relays tasks
from the website to the engine. A tray icon (or a small floating bar) shows its state and offers
Stop, Take Over and Quit. Every menu entry calls one controller method.

The companion keeps its state in `$OCADE_HOME/companion/` (or `~/.ocade/companion/` when `OCADE_HOME`
is unset): `config.json`, `companion.log`, the kill-switch file, and secrets that have no OS keyring
to go in. The device token goes to the OS keyring; without a keyring backend it goes to a 0600 file
in that folder.

## Install

At this commit the repository installers install the OCADE engine only. Neither `scripts/install.sh`,
`scripts/install.ps1` nor `scripts/install.cmd` refers to the companion. From a checkout:

```bash
bash scripts/install.sh --channel stable --non-interactive     # macOS, Ubuntu
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1 -Channel stable -NonInteractive   # Windows
```

`scripts/install.cmd` is a launcher that fetches and runs the `install.ps1` published on the website.

Install the companion package from the checkout (`tray` adds the tray icon; `build` adds PyInstaller):

```bash
python -m pip install "./apps/companion[tray]"
ocade-companion install         # runs the engine installer (--channel stable|main, --dry-run to print it)
ocade-companion pair            # prompts for the 6-digit code from the website
```

The release installer that ships the companion itself is not in this commit. The companion executable
comes from `apps/companion/build.py`, and `scripts/releases/companion_publish.py` uploads it.

## Update

There is no in-app updater. Reinstall the companion package from the newer checkout, and re-run the
engine installer (or `ocade-companion install`) to update the engine:

```bash
python -m pip install --upgrade "./apps/companion[tray]"
```

`ocade-companion install` updates the engine only. The runbook's update check (CRM-09) runs the newer
release installer over the existing install; that installer is not part of this commit.

## Uninstall

```bash
ocade-companion uninstall --dry-run     # list every step; change nothing
ocade-companion uninstall               # asks first; --yes skips the question
```

It stops the running companion (and its engine), removes the autostart entry, deletes the local
device token and engine key, removes the companion folder under the OCADE home, and removes the
companion executable. The OCADE home and the engine stay. A failed stop aborts the rest, so the kill
switch keeps refusing work while the companion is still up. On Windows the executable is deleted a few
seconds after the command exits, because a running program cannot delete itself.

Your account and this device's record stay on the server; remove the device on the website to revoke it
there. A companion installed as a Python package is removed with `pip uninstall ocade-companion`.

## Run

```bash
ocade-companion status                  # paired, kill switch, engine on PATH
ocade-companion run --mode auto         # tray if usable, else floating bar, else headless
ocade-companion run --mode tray         # fails loudly when pystray, Pillow or a display is missing
ocade-companion run --mode headless     # no window; waits until stopped
ocade-companion kill-switch on          # refuse all tasks and approvals until switched off
```

Logs go to `companion.log` in the companion folder. Secrets are redacted before they are written.

## Secrets: keyring and file fallback

Two secrets are stored: `device-token` (from pairing) and `engine-key` (the local engine's key). Each is
written to the OS keyring (service name `ocade-companion`). When no keyring backend works (headless
Linux without a Secret Service), it is written instead to `<companion dir>/<account>.secret` with mode
0600 (the folder is created 0700, and the write goes through a temp file and an atomic rename). When a
later save reaches the keyring, the file copy is removed. A read tries the keyring first, then the
file. `ocade-companion pair` prints which one was used ("keyring" or "file"). Values are never printed
or logged. `uninstall` deletes both copies.

## Stop, SIGTERM and the kill switch

- **Kill switch:** a marker file named `KILL_SWITCH` in the companion folder. While it exists the
  permission gate refuses every task and approval (`kill_switch_engaged`), and it survives a restart.
  Switch it with `ocade-companion kill-switch on|off` or the tray / floating bar entries.
- **SIGTERM:** `ocade-companion run` turns SIGTERM into a normal exit that calls `companion.quit()`,
  which stops the engine (it runs in its own session, so it would otherwise be orphaned). On macOS the
  tray blocks Python's signal handling, so a watcher thread waits for SIGTERM, quits the companion,
  releases the run lock and exits.
- **Uninstall order:** `uninstall` engages the kill switch first, then sends SIGTERM to the running
  companion (Windows has no SIGTERM, so it uses `taskkill /PID <pid> /T /F`). If the companion cannot
  be stopped, the remaining steps are skipped and the kill switch stays on.
- Only one companion runs per OCADE home; a second `run` fails with "another ocade-companion is
  already running".

## Build

`apps/companion/build.py` packages the companion as a single PyInstaller executable. Install the
`build` and `tray` extras first: without `tray`, pystray is not installed, so the executable has no
tray backend and the LGPL notices for pystray and python-xlib are not written.

```bash
python -m pip install "./apps/companion[build,tray]"
python apps/companion/build.py --dry-run     # print the PyInstaller command and write the notices
python apps/companion/build.py               # build apps/companion/dist/ocade-companion
python apps/companion/build.py --out-dir DIR # write the executable and notices to DIR instead
```

Every build also writes `licenses/` (the licence texts of the bundled LGPL packages, pystray and
python-xlib, when installed) and `SOURCE-OFFER.txt` (where their source is obtained, and the
companion's repository) next to the executable. A failed build writes no notices. See
`docs/companion-dependency-licences.md` for what each dependency's licence is.

## Tests

```bash
cd apps/companion
python -m pip install -e ".[dev]"   # pytest, plus the runtime dependencies httpx and keyring
pytest
```

The tests use a temporary HOME and `OCADE_HOME`, an in-memory keyring and a fake cloud. They never
touch `~/.ocade` or the desktop keyring, and they start no PyInstaller build.

## Platform notes

- **Windows:** the engine installer is `scripts\install.ps1`. The tray build is windowed, so no console
  opens. The token is stored in the Windows credential store through
  `keyring`.
- **macOS:** the tray uses pystray's macOS backend (`pystray._darwin`). The runbook's clean-machine
  check grants Accessibility and Screen Recording in System Settings; the code does not check those
  two permissions itself.
- **Ubuntu desktop:** the tray uses pystray's Xorg backend (`pystray._xorg`, via python-xlib). It needs
  `DISPLAY` or `WAYLAND_DISPLAY` set, and a StatusNotifier or AppIndicator host to show the icon. On
  GNOME that host is the AppIndicator extension. `--mode auto` uses the tray when pystray, Pillow and a
  display are present, else the floating bar, else headless; `--mode tray` fails loudly when they are
  missing. Without a Secret Service, tokens go to the 0600 file fallback.
