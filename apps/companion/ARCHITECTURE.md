# Standalone Companion: architecture

Status: skeleton. The decision below is accepted for this branch. The pieces marked
"not yet built" are listed in [Open items](#open-items).

## Decision

A small standalone **TypeScript process** (`apps/companion/`, run on Node) that:

1. **Owns the lifecycle**: Start, Pause, Resume, Disconnect and Stop, plus a tray menu model.
2. **Supervises the bundled Python engine** as a child process. "Embeds" here means
   bundled and supervised, not linked into the process. The engine is started and
   stopped through the CLI the desktop app already uses: `python -m ocade_cli.main gateway ensure --json`
   and `gateway stop`. No new Python surface is added.
3. **Pairs the computer with the account** by a one-time device code (RFC 8628 shape).
   The pairing state machine is a pure reducer.
4. **Talks to the website over an outbound-only authenticated channel.** The companion opens no
   listening socket. Its only control surface is the tray.

Core logic is pure TypeScript with zero runtime dependencies. Every side effect goes through a
port (`src/ports.ts`), so the core runs under `node --test` with fakes. Electron, the keychain,
the real HTTP pairing API and the real channel are adapters behind those ports.

## Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Add a companion mode to `apps/desktop` (Electron) | Desktop is a full chat client. Its main process, window lifecycle and update flow are coupled to the app being open. A background companion would need Electron as a hard dependency and would be entangled with desktop state. Desktop reuse is listed below instead. |
| Pure Python companion with `pystray` | Tray fidelity on Linux is weaker than a native StatusNotifier client, and `apps/desktop/electron/tray-host.ts` already solves the host-detection problem. The consumers (desktop, web) are TypeScript, so the status model is best defined in TypeScript. Kept as the fallback if Node is unacceptable. |
| Tauri shell (as `apps/bootstrap-installer/src-tauri`) | Small footprint, but it adds a Rust toolchain to the build for a menu. All logic would stay in TypeScript anyway. Revisit only if Electron's footprint is rejected. |
| Companion-owned inbound HTTP/IPC control API | Widens the attack surface. Local control stays on the tray, and remote control goes through the authenticated outbound channel. |
| Store the device token in `config.yaml` | Secrets are not config. The token lives in an OS keychain behind `CredentialStore`. |
| Reuse `gateway/pairing.py` for device pairing | That module pairs chat-platform DM users. It is a different concept, and the name collision is intentional to avoid. |
| Run the engine in-process (CPython embedded in Node) | Couples crashes and memory to the companion. The gateway already has a daemon contract, and the engine is multi-profile. |

## Module map

| File | Role |
|---|---|
| `src/ports.ts` | Every side effect: `Clock`, `PairingApi`, `CredentialStore`, `EngineLauncher`, `Channel`, `TrayPort`. |
| `src/pairing.ts` | Pairing reducer `(state, event, now) -> {state, rejected}` with a transition table. |
| `src/status.ts` | The versioned, frozen status snapshot that consumers read. |
| `src/companion.ts` | `createCompanion(deps)`: lifecycle table, serial command queue, poll loop, status. |
| `src/tray.ts` | `buildTrayMenu(status)` (pure) and `runTrayAction(companion, action)`. |
| `src/engine.ts` | `EngineLauncher` backed by `python -m ocade_cli.main gateway attach|ensure|stop`. Stops only a gateway it started. |
| `src/main.ts` | Headless entry: stdin commands stand in for the tray. `--demo` uses in-memory fakes. |
| `src/fakes.ts` | In-memory adapters for tests and the demo. |
| `src/index.ts` | **Public surface.** Other areas import only from here. |

## Lifecycle contract

Each command returns `{ accepted, status }`. `accepted` means the command was legal in the state
it found. Failures of the engine or channel do not reject a command. They appear in
`status.engine` and `status.channel`. Commands run one at a time through a serial queue. A Stop
issued during a pending pairing request waits for that request and does not race it.

| Command | Legal from | Result | Side effects |
|---|---|---|---|
| `start` | `stopped` | `running` (or `stopped` with `engine.error` set) | Starts the engine. If a credential is stored, restores `paired` and connects the channel. |
| `pause` | `running` | `paused`, `acceptingWork=false` | Engine and channel stay up. Remote work is refused by whoever consumes `acceptingWork`. |
| `resume` | `paused` | `running` | Undoes Pause. |
| `pair` | `running`, `paused`, with pairing `unpaired` or `failed` | `awaiting_approval` (or `failed: transport`) | Requests a device code, then polls on the granted interval. |
| `disconnect` | Pairing `paired`, `awaiting_approval` or `failed`, from any lifecycle | pairing `unpaired`, channel `offline` | Cancels any pending poll. Disconnects the channel. Wipes the credential locally first, then revokes server-side best-effort. **Engine stays up.** |
| `stop` | `running`, `paused` | `stopped`, engine `down`, channel `offline` | Cancels pairing (`awaiting_approval` returns to `unpaired`). Stops the engine **only if this companion started it** (see Engine ownership). **Paired state survives**, so the next `start` restores it. The headless entry then exits. |

Any other (state, command) pair returns `accepted: false` with the unchanged status. The tests
cover each illegal pair.

Pause, Resume and Stop are not the same operation: Pause keeps everything connected, and
Stop tears everything down.

## Engine ownership

`gateway ensure --json` attaches to a gateway that is already serving and does not report whether it
started one. So the engine adapter probes first with `gateway attach --json` (no `--start`, which never
starts a gateway):

- Probe succeeds: another owner (desktop, the messaging gateway) runs it. `start` records no ownership,
  and `stop` leaves it running.
- Probe fails: `start` runs `ensure`, which starts the gateway for this companion. `stop` runs `gateway stop`.

Residual risk: another client can start a gateway between the probe and `ensure`. The companion then
owns it by mistake and stops it on Stop. Closing that window needs an ownership signal from `ensure`
(see Open items).

## Pairing

The reducer models RFC 8628 (device authorization grant). It is the same shape as the polling
loop in `ocade_cli/auth_device_flow.py`.

States: `unpaired` → `requesting` → `awaiting_approval{userCode, verificationUri, expiresAt, intervalMs}`
→ `paired{deviceId}`. Failures are `failed{reason: denied | expired | transport}`, and
`failed` can retry.

- `slow_down` adds `SLOW_DOWN_STEP_MS` (5 s) to the interval, as in RFC 8628 section 3.5.
- `expiresAt` = `now` + `expires_in`, computed from the injected clock.
- `authorization_pending` (a `pending` poll) keeps the state.
- A transport error on a poll counts as `pending`. The loop stops only at expiry or on a terminal answer.
- A stale answer after Disconnect or Stop is rejected by the reducer, so a credential is never re-adopted.

The device code is held only in the controller's closure. It is never in the state or in status.

### Proposed website contract (not yet built, for the website owner to confirm)

| Call | Request | Response |
|---|---|---|
| `POST /api/companion/pairing/device-code` | none | `{device_code, user_code, verification_uri, expires_in, interval}` |
| `POST /api/companion/pairing/token` | `{device_code}` | `{device_id, token}` on approval, or RFC 8628 errors: `authorization_pending`, `slow_down`, `access_denied`, `expired_token` |
| `POST /api/companion/pairing/revoke` | `Authorization: Bearer <token>` | `204` |

Mapping for `PairingApi`: `authorization_pending` → `pending`, `slow_down` → `slow_down`,
`access_denied` → `denied`, `expired_token` → `expired`, and a success body → `approved`.
Paths are proposals. They are not written anywhere in this change.

## Status model

`CompanionStatus` (`src/status.ts`) is the contract for other agents:

```
{ schemaVersion: 1, lifecycle, acceptingWork, pairing, channel, engine, updatedAt }
```

- `lifecycle`: `stopped | starting | running | paused | stopping`
- `pairing`: the `PairingState` above (`userCode` and `verificationUri` are safe to show)
- `channel`: `offline | connecting | online | retrying`
- `engine`: `{state: down | starting | up | error, error}`, with a sanitised one-line error

Rules: the snapshot is frozen and JSON-serialisable. It never contains a device token or a device code
(a test enforces this). Add fields freely. Rename or remove fields only with a `schemaVersion` bump.

## Public surface

Exported from `apps/companion/src/index.ts`:

- Functions: `createCompanion(deps): Companion`, `reducePairing(state, event, now)`,
  `buildTrayMenu(status)`, `runTrayAction(companion, action)`
- Constants: `STATUS_SCHEMA_VERSION` (1), `SLOW_DOWN_STEP_MS` (5000)
- `Companion`: `getStatus()`, `subscribe(listener) → unsubscribe`, `start()`, `pause()`, `resume()`,
  `pair()`, `disconnect()`, `stop()`. Each returns `Promise<CommandResult>`.
- `CompanionDeps`: `{clock, pairingApi, credentials, engine, channel}`, all ports
- Ports (types): `Clock`, `PairingApi`, `DeviceCodeGrant`, `PollResult`, `DeviceCredential`,
  `CredentialStore`, `EngineLauncher`, `Channel`, `ChannelState`, `TrayPort`
- Status (types): `CompanionStatus`, `LifecycleState`, `EngineState`, `EngineView`
- Pairing (types): `PairingState`, `PairingEvent`, `PairingFailure`, `PairingStep`
- Tray (types): `TrayMenu`, `TrayItem`, `TrayAction`

Changing this list is a contract change. Update this file in the same change.

## Desktop seam

No file under `apps/desktop/` is changed or created here. When desktop integrates, it imports
the types from this package and routes `start`, `pause` and the rest through its own IPC.
`apps/desktop/electron/companion/` is not needed yet, so it is not created.

## Reuse for the real adapters (read, not imported)

- `apps/desktop/electron/tray-host.ts`: detects whether a Linux StatusNotifier host exists.
  Electron can construct a Tray where none is shown, so the tray adapter needs this check.
- `apps/desktop/electron/singleton-lock.ts`: single-instance guard for the companion.
- `apps/desktop/electron/native-token-store.ts` and `secret-storage-policy.ts`: candidate
  `CredentialStore`. Check first whether they depend on Electron's `safeStorage`.
- `apps/desktop/electron/local-gateway-python.ts`: Python discovery, if the companion needs it.
- `ocade_cli/auth_device_flow.py`: the reference RFC 8628 client.

## Open items

1. **Electron tray adapter.** Not built. It must render `buildTrayMenu` and call
   `runTrayAction`. The headless adapter in `main.ts` proves the wiring.
2. **Keychain `CredentialStore`.** Not built. The headless build keeps the token in memory, so
   pairing is lost on process restart. This is the largest functional gap.
3. **HTTP `PairingApi`** against the website endpoints above. Not built, and the website owner must confirm the paths.
4. **Channel adapter** (outbound WebSocket or long-poll, reconnect with backoff). Not built. Contract: `onState` must not be called after `disconnect()` resolves. The controller ignores such late reports anyway, but the adapter should not send them.
5. **Engine not exercised against a live engine.** The Python side was not installed in this checkout.
   The probe, `ensure` and `stop` exit codes need checking. `gateway stop` without `--yes` may refuse
   while runs are active. The engine owner should decide the Stop behaviour.
6. **Ownership signal.** `ensure --json` should report whether it started a gateway or attached to one.
   That removes the probe race above. The change belongs to the gateway runtime owner.
7. **Profile binding.** The engine commands run without `--profile`, so they target the default profile
   implicitly. The companion should pass its profile explicitly once one is chosen. Root AGENTS.md
   requires explicit profile binding for code that runs outside a turn.
8. **Bundled runtime.** The Decision says the engine is bundled. The adapter only runs `python3` (or the
   path passed on the command line). Bundled-runtime resolution is not built. Reuse
   `apps/desktop/electron/payload-backend.ts` and `apps/desktop/electron/local-gateway-python.ts` as references.
9. **Package wiring.** `apps/companion` has no `package.json`, so it is not a pnpm workspace package
   and `pnpm-lock.yaml` is unchanged. Adding one needs a `pnpm-lock.yaml` importer entry, which is outside this area. It must also set `"type": "module"`. Until then, Node prints a module-type reparse warning.
10. **Lint.** No ESLint config is applied to this folder yet.

## Running

```
node --test apps/companion/src/*.test.ts                  # tests (Node 22.18+ strips types)
node apps/companion/src/main.ts --demo                    # headless walkthrough with fakes
node apps/companion/src/main.ts [python]                  # real engine, no pairing endpoint yet
```

Typecheck: `tsc -p apps/companion/tsconfig.json`. It needs a Node type library on `typeRoots`
because no `node_modules` exists here.
