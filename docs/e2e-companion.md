# Companion end-to-end workflow

`.github/workflows/e2e-companion.yml` builds the PyInstaller companion on hosted Linux, Windows and macOS
runners and drives it the way a user would: install, pair, run with the real engine on Gemini, run
tasks, STOP, kill switch, uninstall. It runs on pushes to `claude/**` and on `workflow_dispatch` only
(inputs: `gemini_model`, `max_gemini_calls`). It never talks to a real Supabase project.

The hosted-runner matrix in `companion-matrix.yml` (unit tests, build dry-run) is separate. The manual
checks in `docs/companion-real-machine-runbook.md` stay manual: signed installers, notarization,
Accessibility and Screen Recording grants and tray clicks cannot be driven from a runner.

## Pieces

| Path | What it is |
|---|---|
| `scripts/ci/e2e-companion/stub_server.py` | Stdlib stub of `ocade-device-pair` and `ocade-device-tasks` (POST pair; GET `/tasks`; POST `/tasks/{id}/claim`; PATCH `/tasks/{id}`), with the status machine and sticky statuses, plus loopback `/_admin/*` routes to issue codes and queue tasks. |
| `scripts/ci/e2e-companion/gemini_budget.py` | Local forwarding proxy to `generativelanguage.googleapis.com`: counts requests, answers 429 after `MAX_GEMINI_CALLS` (30), caps output tokens per request (`MAX_OUTPUT_TOKENS`, 2048). |
| `scripts/ci/e2e-companion/tiny_engine.py` | Tiny fake of the engine's `/v1/runs` API, used when there is no Gemini key and for deterministic approval and STOP checks. |
| `scripts/ci/e2e-companion/inproc_checks.py` | The real companion code (controller, relay, queue, pairing, permissions) against the stub and the tiny engine: STOP, approval answered, held while paused, denied by the kill switch, capability off the allowlist, kill switch refusing tasks. |
| `scripts/ci/e2e-companion/e2e_driver.py` | The per-OS orchestrator. Writes `results.md`, `results.json`, copies logs, and appends to the job summary. |
| `apps/companion/tests_e2e/` | pytest tests for the helpers (stub server tested through the companion's own `PairingClient` and `SupabaseTaskQueue`). Run: `pytest apps/companion/tests_e2e`. Kept out of `apps/companion/tests`. |

## How the engine is wired

- The companion starts `engine_argv` from `config.json`. For the real engine that is
  `<scripts>/ocade gateway run`; the companion generates `API_SERVER_KEY` and puts it in the child's
  environment, which is what enables the API server (`gateway/config_env.py`, port 8642 by default).
- Gemini: `$OCADE_HOME/config.yaml` sets `model.provider: gemini` and `model.default` to the cheapest
  Flash model (`gemini-3.1-flash-lite-preview`, override with the `gemini_model` input) and
  `approvals.mode: manual`. `GEMINI_API_KEY` comes from the GitHub secret of that name, as an
  environment variable only; it is masked and scrubbed from copied logs.
- Cost bound: `GEMINI_BASE_URL=http://127.0.0.1:<port>/generativelanguage.googleapis.com`. The path
  keeps the Google host name because the engine only uses its native Gemini client for a base URL
  that contains it (`agent/gemini_urls.py`). The driver fails the job if the proxy saw no call (the
  engine bypassed the cap) or rejected any.
- Without `GEMINI_API_KEY`: a `::notice::` is printed, the Gemini steps are skipped, and the tiny
  engine runs as `engine_argv` so build, pair, status, kill switch and uninstall still run.

## Steps per OS

Common (every OS): helper pytest; build with `python apps/companion/build.py`; upload `dist`;
in-process control checks; copy the executable to a temp install dir; `status` (paired: no, kill
switch: off); `pair` against the stub; start the companion and wait for engine health; a task for a
capability off the allowlist is `denied`; kill switch on keeps a new task `queued`, off lets it run;
`uninstall --yes` while the companion runs; leftovers check. Logs, `results.json`, workspace output and
screenshots are uploaded with `if: always()`.

**Linux (full suite, `xvfb-run -a`, `run --mode headless`).** Three tasks through the real engine,
asserting on files and task status, never on model prose:
a) multi-step file edit (notes.txt becomes alpha/BETA/gamma/delta, count.txt is 4);
b) fetch https://example.com and write a summary file that mentions the page;
c) a chain that creates a directory and removes it with `rm -rf`: the companion answers the engine's
approval with `once`, so the task completes and the directory is gone.
Leftovers: companion process and engine port closed, companion dir, executable, `*.secret` files, XDG
autostart entry.

**Windows (simple suite, tray build started in the background with `--mode auto`).** One simple task.
The windowed build has no stdout, so text that is parsed (`status`) comes from `python -m companion`
with the same environment; exit codes still come from the executable. Leftovers: process gone, the
`HKCU\...\Run` value `ocade-companion` absent, executable removed (deleted a few seconds after the
uninstaller exits), keyring entries absent. Screenshots through PowerShell.

**macOS (simple suite, tray build in the background).** One simple task. Leftovers: process gone,
`~/Library/LaunchAgents/com.ocade.companion.plist` absent, keyring entries absent. Screenshots through
`screencapture`.

STOP and the approval hold/deny paths have no command-line trigger (they are tray actions), so the
driver exercises them in-process with the same classes the tray calls (`Companion.stop`, `pause`,
`resume`, kill switch), against the tiny engine. The process-level checks cover the kill switch
file, the allowlist and uninstall.

## Results

Run 48691052651 on SHA `6216d88a` (tiny engine, no `GEMINI_API_KEY` secret): all three jobs green.

| OS | Build | Control checks | Pair | Task(s) | Kill switch | Uninstall | Gemini calls |
|---|---|---|---|---|---|---|---|
| Linux (xvfb) | pass | 6/6 | pass | denied, simple, approval | pass | pass, nothing left | 0 (skipped) |
| Windows | pass | 6/6 | pass | denied, simple, approval | pass | pass, nothing left | 0 (skipped) |
| macOS | pass | 6/6 | pass | denied, simple, approval | pass | pass, nothing left | 0 (skipped) |

macOS uses the 0600 file fallback for secrets because a headless runner has no unlocked Keychain; the real
Keychain is not covered (owner item 72). Twenty scenario runs (Linux, reference program on the tiny engine)
are green; see `docs/e2e-report.md`. Windows runner screenshots show only the runner console, not the tray.

## Known limits

- The real-engine paths (tasks a, b, c, the Gemini proxy routing, engine start from `pip install -e .`)
  could only be validated on a runner with the key. The stub, proxy, tiny engine, driver and uninstall
  were exercised locally against a built executable.
- Task c depends on the engine asking for approval over `/v1/runs` for a shell `rm -rf`; the engine's
  `unattended_mode` for the API server may deny instead. Adjust the prompt or config if the first run
  shows that.
- Model-driven tasks can fail for model reasons; assertions are on side effects only.
