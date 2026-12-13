---
title: Companion connection mode
---

OCADE Companion connection mode is an explicit native entry point in the existing
Electron application. After building Desktop, developers can launch its Electron
entry with `--companion`. Ordinary Desktop launches keep their existing behavior.
This mode is under development; it is not a published customer installer and does
not execute remote instructions.

The native process owns pairing and the tray. It opens no renderer window and
creates no startup registration by default. On Windows only, the tray offers an opt-in
"Start when I sign in" item: it is off by default, asks for explicit consent, launches
with `--companion`, and Disconnect removes it (Electron login-item arguments are not
supported on macOS or Linux, so no startup item is offered there). Connect requires a local consent dialog before
generating a P-256 device key. The private key is encrypted through Electron
`safeStorage`, stored with the existing private-file writer and never sent to the
server. An unavailable keyring, including Linux `basic_text`, prevents pairing.
The user compares the public-key fingerprint on `https://ocade.in/ocade-jarvis`
and approves the device while signed into the intended account.

The client reuses production protocol 1 at `/api/jarvis/enroll` and
`/api/jarvis/device`: a body hash, method, path, device ID and persisted monotonic
timestamp are covered by each ECDSA signature. Requests use the fixed production
origin, reject redirects, limit responses and serialize signed exchanges.
No Supabase service key or model credential belongs in this process.

## Native key storage verification

The `Companion native keychain verification` workflow runs the real identity module
in three fresh Electron processes: create and sign, restore and sign with a later
timestamp, then revoke and reject further signing. Public-key verification is
independent of the signer. The checks also inspect owner-only POSIX permissions or
the real Windows file ACL. Receipts contain only host architecture, selected
keychain backend and phase results; identity files are deleted and never uploaded.

Linux uses a separate D-Bus session and an isolated, password-protected GNOME
keyring. macOS uses a disposable keychain with a test item restricted to the locked
Electron binary, then restores the prior keychain settings. Windows uses the
runner's native encryption. The driver requires a disposable CI host and verifies
the actual OS and architecture against the requested target.

These native checks are implemented but await hosted receipts. They do not prove
first-install permission dialogs, customer account pairing, signed installation,
updating or website-to-computer execution.

This phase advertises no execution capabilities and refuses all returned commands.
Its connection indicator explicitly says remote actions are unavailable. Task
controls use the existing account-bound broker protocol; complete execution,
permission enforcement and task recovery remain separate acceptance work. Quit
aborts connection activity. Disconnect attempts remote revocation, invalidates the
in-memory key and deletes the local identity even when offline; the user is told
when remote revocation could not be confirmed. On Linux the existing tray-host
watcher stops the process if the tray disappears.

Tests independently verify signatures through WebCrypto, encrypted identity
restoration, account-approval waiting, refusal of remote commands and insecure
keyrings, and cancellation of the native consent dialog. Mock native UI and test
keystores do not establish OS-keychain or clean-machine acceptance. Signed
installers, live account pairing, key rotation, updates, startup consent and
website-to-computer execution still require verification before customer release.

## Tray run mode and website pairing link

- The tray offers **Stay in tray: always on** (default) and **Leave tray after each task**. The choice is stored in `run-mode.json` beside the identity file. Per-task mode quits the Companion when a task it was showing ends. The current build executes no remote actions, so this only takes effect once a task state is reported.
- `ocade-companion://connect` (the portal's "Connect this computer" link) starts the Companion if needed and opens the same consent dialog as the tray item. It never pairs without that dialog, and any other link is ignored. Protocol registration needs an installed build; no installer is published yet.
