# Companion control bar: states and copy

The companion's floating control bar is one small window. It shows the companion's status, one
primary action, STOP, and the two run-mode selections. The tray menu drives the same controller and
offers Pause, Resume, STOP and Take Over with the same labels. It has no run-mode selections and no
kill-switch control.

Source of truth: `apps/companion/companion/control_bar.py` (states, copy, keys).
Rendering: `apps/companion/companion/floating_bar.py` (tkinter, no decisions of its own).

## Design rules

- **STOP is always shown and always enabled.** It is the only red control, on the right, in the same
  place in every state. It also works with the kill switch on.
- **One primary action at a time** (Hick's law). It is the large button under the status line, and it
  is the action most likely wanted now. Its phase decides which one.
- **Secondary actions are small and only shown when they apply.** A control that does nothing in the
  current phase is left out, not greyed out. Take Over only appears while a task is active.
- **Labels are always visible.** No icon-only controls. Every control has a one-line hint, shown under
  the status line while its action is primary.
- **Keyboard reachable.** Tab moves between controls; each control has a key (below). Keys work while
  the bar's window has focus. There are no global hotkeys.
- **Targets are large.** The primary button and STOP use 14 pt bold text with 10 px vertical padding;
  the secondary buttons use 11 pt with 6 px. The window does not resize between states.

## Phases

The phase comes from the controller's status. The first matching row wins.

| Phase | When | Primary (large) | Secondary (small) | STOP |
|---|---|---|---|---|
| `kill_switch` | the kill switch file exists | Turn kill switch off | Take Over, if a task is active | yes |
| `stopped` | STOP was pressed and not yet resumed | Resume | none | yes |
| `paused` | Pause was pressed and not yet resumed | Resume | Take Over, if a task is active | yes |
| `working` | a task is active | Take Over | Pause | yes |
| `idle` | no task, not paused, not stopped | Pause | none | yes |

## Controls and copy

| Control | Label on the button | Key | Hint shown under the status line |
|---|---|---|---|
| STOP | `STOP` | Escape | Stop the running task now. New tasks wait until you press Resume. |
| Pause | `Pause` | p | Hold approval requests until you resume. New tasks can still start. |
| Resume | `Resume` | r | Send held approvals and accept new tasks again. |
| Take Over | `Take Over` | t | Stop the agent's run here and mark the task handed over to you. |
| Kill switch off | `Turn kill switch off` | k | Let tasks and approvals run again. |
| Standard | `Standard` | 1 | Use the routing settings as they are. |
| Swarm | `Swarm` | 2 | Let Swarm choose the model for each subagent. |
| Live | `Live` | 3 | Show each approval request in the bar as it arrives. |
| Background | `Background` | 4 | Keep approval requests out of the way until you open the bar. |

Closing the bar window (its title-bar close button) quits the companion, as the tray's Quit does.

### Status line

The status line is the one-line status from `status_text`, shown in the bar and the tray:

- `OCADE: running, engine <engine>, <n> task(s)`
- `OCADE: paused, engine ...` / `OCADE: stopped, engine ...` / `OCADE: kill switch on, engine ...`
- an appended `, <k> approval(s) held` when approvals are waiting.

`<engine>` is the supervisor state: `stopped`, `starting`, `healthy`, `unhealthy` or `refused`.
`refused` means another gateway already serves this OCADE home.

## Wire statuses and what the bar says about them

The task statuses on the wire are the ones in `supabase/functions-pending/ocade-device-tasks/README.md`.
The bar counts a task only once its run has started, so the count is the number of tasks in `running`.

| Wire status | Meaning | Where the user sees it |
|---|---|---|
| `queued` | waiting for this device | not in the bar (the task list is not shown) |
| `claimed` | this device took it, run not started yet | not counted until the run starts |
| `running` | the engine run started | counted in `<n> task(s)`; Take Over is offered |
| `completed` | the run finished | the count drops |
| `failed` | the run failed, or could not start or be recorded | the count drops |
| `denied` | the task's capability is not on this companion's allowlist | the count never rises |
| `stopped` | ended by STOP (sticky) | the count drops; Resume is offered |
| `handed_over` | ended by Take Over (sticky) | the count drops |

`paused`, `done` and the phase names above are companion-local. They are not wire statuses. The
companion never reports `paused` to the server, and `done` is `completed` on the wire.

## What the controls do, and what they do not yet do

| Control | Effect today | Status |
|---|---|---|
| STOP | stops every active engine run; reports `stopped`; refuses new claims until Resume | implemented, tested over HTTP to a fake server |
| Pause | withholds approval answers until Resume | implemented; new tasks still start (see below) |
| Resume | clears Pause and STOP; sends held approvals | implemented |
| Take Over | stops the run and reports `handed_over` | implemented |
| Kill switch off | removes the kill switch file | implemented |
| Standard / Swarm | local selection only | **not sent to the engine**: `/v1/runs` has no field for it |
| Live / Background | local selection only | **not sent to the engine**, and the bar does not yet change how approvals are shown |

Two things the copy must not hide:

1. **Pause does not stop new tasks.** The relay withholds approvals while paused but still claims
   queued tasks. The hint says so. Changing this is a behaviour decision, not a copy change.
2. **The mode selections have no effect yet.** No engine or contract field carries them. They are
   kept in the bar so the layout and keys are settled; wiring them is a separate change.

## Pairing: the website shows the code, the companion enters it

1. On `/connect` the signed-in user presses **Get a pairing code**. The site calls
   `POST ocade-device-pair/start` with the user's session and shows the code as `123 456` with a
   live `m:ss` countdown (10 minutes). At zero the code is hidden and **Get a new code** issues a
   fresh one. The site never submits a code and never sees or shows the device token.
2. On the computer, `ocade-companion pair` asks for the code. Spaces and hyphens are dropped, and
   anything but six digits is refused before any request. The companion posts the code to the
   function root and keeps the returned device token in the OS keyring, or in a private file when no
   keyring is available.
3. Refusals the user sees (no code or response body is echoed; the HTTP status is appended):

   | Server answer | Companion says |
   |---|---|
   | `401 invalid_code` | the code is wrong, has expired, or was already used; get a new code on the website |
   | `429 too_many_attempts` | too many wrong codes from this network; wait 10 minutes |
   | `400 invalid_request` | update the companion, then try again |
   | `503` or other 5xx | the pairing service is unavailable; try again in a few minutes |
   | no connection | could not reach the pairing service; check the connection |

   The server answers a single `invalid_code` for wrong, expired and used codes, so the companion
   cannot tell the user which one it was.

Sources: `apps/site/src/pages/ConnectComputer.tsx`, `apps/companion/companion/pairing.py`, contract in
`supabase/functions-pending/ocade-device-pair/README.md`.

## Verification

- Headless state machine: `apps/companion/tests/test_control_bar.py`. Every combination of paused,
  stopped, kill switch and active task is checked for one primary action, STOP present, Take Over
  only while a task is active, a label, hint and key on every control, unique keys, and one controller
  call per run action.
- Tk rendering: smoke-tested under Xvfb with injected key presses. `p` pauses, `r` resumes, `Escape`
  stops, `t` takes over, and `2` changes the local selection without calling the controller. The bar
  closes cleanly when the controller closes.
- Frozen binary (Linux, PyInstaller 6.22.3): `status`, `kill-switch on|off`, `run --mode float` under
  Xvfb and `run --mode headless` both stay up and write no tracebacks to the companion log.

Not verified:

- the tray (pystray) on a real desktop: no StatusNotifier or AppIndicator host was available;
- Windows and macOS builds, and their tray and windowed behaviour;
- the bar under Wayland without XWayland, and focus behaviour on a real window manager.
