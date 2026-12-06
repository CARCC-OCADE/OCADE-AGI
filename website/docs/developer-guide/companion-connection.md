---
title: Companion connection mode
---

OCADE Companion connection mode is an explicit native entry point in the existing
Electron application. After building Desktop, developers can launch its Electron
entry with `--companion`. Ordinary Desktop launches keep their existing behavior.
This mode is under development; it is not a published customer installer and does
not execute remote instructions.

The native process owns pairing and the tray. It opens no renderer window and
creates no startup registration. Connect requires a local consent dialog before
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
