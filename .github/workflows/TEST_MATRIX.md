# Runner test matrix: owner trigger guide

Scope: 20 test slots (Windows 4 e2e + 4 individual, Linux 2 e2e + 5 individual, macOS 1 e2e + 4 individual).

**Read this first**

- The owner's slot names are not in this repository. A search for "individual" and for a matrix definition found nothing. The slot IDs below (`W-E2E-1`, `L-IND-3`, ...) are assigned here, not the owner's names. Relabel them to match the owner's list.
- Labels used here: **e2e** = install, update or desktop journey workflow. **individual** = one target or one leg.
- Nothing here changes workflow behaviour. Every command was checked against the workflow `on:` blocks and `inputs` on this base.
- **Push first.** Every `--ref` below is the integration branch `claude/blissful-ritchie-28ojgc`. It must be pushed to origin before any command works. Base commit is `781765a7`. The branch tip has moved on (at writing, `077a076e`); the runs use whatever is pushed.
- **Serialize the `install-e2e.yml` slots.** `install-e2e.yml` uses concurrency group `install-e2e-<ref>` with `cancel-in-progress: true` on dispatch. Each new dispatch on the same ref cancels the run before it. Fire the 13 `install-e2e.yml` slots one at a time. Wait for each run to finish in the Actions UI before firing the next. Only the Actions API is blocked here, so check in the UI.
- Other groups: `windows-install-update-e2e.yml` has its own group and cancels only itself. `desktop-bundle-smoke.yml` has no concurrency group, so its four slots can run in parallel. A `ci.yaml` dispatch on the same ref cancels an older `ci.yaml` dispatch (`ci-<ref>` group).
- Dispatch works only for `workflow_dispatch` inputs. Inputs that exist only on `workflow_call` cannot be passed with `gh workflow run`.

## Route semantics (install-e2e.yml)

`route` is read by `scripts/sandbox/generate-e2e-matrix.mjs`, `selectRoute()`:

- Presets: `all`, `both` (= linux legs), `windows-desktop`, `macos-desktop`, `bundled`, `windows-bundled`, `macos-bundled`.
- Anything else is a substring match against the leg name (`entry.name.includes(route)`). A route that matches nothing fails the run on purpose.
- Leg names look like `linux: installer-script -> ocade-update (HEAD -> NEXT)`. The `(HEAD -> NEXT)` start is always generated, so the individual slots below use it. It needs no tag.
- The `*-bundled` routes need a manifest (`windows-bundle-manifest` or `macos-bundle-manifest`). With none, the run fails fast in the validate job.
- Some legs skip by design (grey) when their driver cannot run them yet. This is expected.

## Slot table

Bucket key: **direct** = `gh workflow run` on a dispatchable file. **indirect** = reached through a parent or a branch push. **NO WORKFLOW** = nothing in the repo reaches it.

| Slot | OS | Kind | Workflow file | Input | Bucket |
|---|---|---|---|---|---|
| W-E2E-1 | windows | e2e | `install-e2e.yml` | `route=windows-desktop` | direct |
| W-E2E-2 | windows | e2e | `install-e2e.yml` | `route=windows-bundled` + manifest | direct (prereq) |
| W-E2E-3 | windows | e2e | `windows-install-update-e2e.yml` | none required | direct |
| W-E2E-4 | windows | e2e | `windows-venv-e2e.yml` | push to `wine2e/**` | indirect |
| W-IND-1 | windows | individual | `desktop-bundle-smoke.yml` | `win32/x64/msix` + sha | direct (prereq) |
| W-IND-2 | windows | individual | `desktop-bundle-smoke.yml` | `win32/arm64/msix` + sha | direct (prereq) |
| W-IND-3 | windows | individual | `desktop-bundle-smoke.yml` | `win32/x64/msixbundle` + sha | direct (prereq) |
| W-IND-4 | windows | individual | `desktop-bundle-smoke.yml` | `win32/arm64/msixbundle` + sha | direct (prereq) |
| L-E2E-1 | linux | e2e | `install-e2e.yml` | `route=both` | direct |
| L-E2E-2 | linux | e2e | `ci.yaml` (runs `e2e-desktop-core.yml`, `e2e-desktop-update.yml`, `tests.yml` e2e) | dispatch, no inputs | indirect (coarse) |
| L-IND-1 | linux | individual | `install-e2e.yml` | leg `linux: installer-script -> installer-script (HEAD -> NEXT)` | direct |
| L-IND-2 | linux | individual | `install-e2e.yml` | leg `linux: installer-script -> installer-script+desktop (HEAD -> NEXT)` | direct |
| L-IND-3 | linux | individual | `install-e2e.yml` | leg `linux: installer-script -> ocade-update (HEAD -> NEXT)` | direct |
| L-IND-4 | linux | individual | `install-e2e.yml` | leg `linux: installer-script -> ocade-desktop-app-update (HEAD -> NEXT)` | direct |
| L-IND-5 | linux | individual | `install-e2e.yml` | leg `linux: installer-script+desktop -> ocade-desktop-app-update (HEAD -> NEXT)` | direct |
| M-E2E-1 | macos | e2e | `install-e2e.yml` | `route=macos-desktop` | direct |
| M-IND-1 | macos | individual | `install-e2e.yml` | leg `macos: installer-script -> ocade-update (HEAD -> NEXT)` | direct |
| M-IND-2 | macos | individual | `install-e2e.yml` | leg `macos: installer-script+desktop -> ocade-desktop-app-update (HEAD -> NEXT)` | direct |
| M-IND-3 | macos | individual | `install-e2e.yml` | leg `macos: desktop-installer@latest -> open-app-update (HEAD -> NEXT)` | direct |
| M-IND-4 | macos | individual | `install-e2e.yml` | leg `macos: desktop-installer@latest -> ocade-desktop-app-update (HEAD -> NEXT)` | direct |

Tally: 20 slots. Direct 18, indirect 2, NO WORKFLOW 0. Mapped 20, missing 0. The individual leg choices for Linux and macOS were picked here to cover each install and update method once. The owner should swap in the legs they meant.

## Commands

Set `SHA` to a commit that has a staged artifact (see prerequisites). Quote every `route` value.

```sh
BR=claude/blissful-ritchie-28ojgc

# W-E2E-1
gh workflow run install-e2e.yml --ref $BR -f route=windows-desktop

# W-E2E-2 (replace the URL with the owner's signed Windows manifest; HTTPS only)
gh workflow run install-e2e.yml --ref $BR -f route=windows-bundled \
  -f windows-bundle-manifest='<HTTPS windows manifest URL>'

# W-E2E-3
gh workflow run windows-install-update-e2e.yml --ref $BR

# W-E2E-4 (no dispatch: the owner pushes a branch matching wine2e/**)
#   git push origin <local-branch>:wine2e/<name>

# W-IND-1..4 (run in parallel is fine)
gh workflow run desktop-bundle-smoke.yml --ref $BR -f platform=win32 -f arch=x64   -f format=msix        -f sha=$SHA -f public-base=https://releases.ocade.in/ -f commit-build=true
gh workflow run desktop-bundle-smoke.yml --ref $BR -f platform=win32 -f arch=arm64 -f format=msix        -f sha=$SHA -f public-base=https://releases.ocade.in/ -f commit-build=true
gh workflow run desktop-bundle-smoke.yml --ref $BR -f platform=win32 -f arch=x64   -f format=msixbundle  -f sha=$SHA -f public-base=https://releases.ocade.in/ -f commit-build=true
gh workflow run desktop-bundle-smoke.yml --ref $BR -f platform=win32 -f arch=arm64 -f format=msixbundle  -f sha=$SHA -f public-base=https://releases.ocade.in/ -f commit-build=true

# L-E2E-1
gh workflow run install-e2e.yml --ref $BR -f route=both

# L-E2E-2 (coarse: runs every CI lane, E2E included)
gh workflow run ci.yaml --ref $BR

# L-IND-1..5 (one at a time; see concurrency note)
gh workflow run install-e2e.yml --ref $BR -f route='linux: installer-script -> installer-script (HEAD -> NEXT)'
gh workflow run install-e2e.yml --ref $BR -f route='linux: installer-script -> installer-script+desktop (HEAD -> NEXT)'
gh workflow run install-e2e.yml --ref $BR -f route='linux: installer-script -> ocade-update (HEAD -> NEXT)'
gh workflow run install-e2e.yml --ref $BR -f route='linux: installer-script -> ocade-desktop-app-update (HEAD -> NEXT)'
gh workflow run install-e2e.yml --ref $BR -f route='linux: installer-script+desktop -> ocade-desktop-app-update (HEAD -> NEXT)'

# M-E2E-1
gh workflow run install-e2e.yml --ref $BR -f route=macos-desktop

# M-IND-1..4 (one at a time)
gh workflow run install-e2e.yml --ref $BR -f route='macos: installer-script -> ocade-update (HEAD -> NEXT)'
gh workflow run install-e2e.yml --ref $BR -f route='macos: installer-script+desktop -> ocade-desktop-app-update (HEAD -> NEXT)'
gh workflow run install-e2e.yml --ref $BR -f route='macos: desktop-installer@latest -> open-app-update (HEAD -> NEXT)'
gh workflow run install-e2e.yml --ref $BR -f route='macos: desktop-installer@latest -> ocade-desktop-app-update (HEAD -> NEXT)'
```

## Prerequisites and caveats

- **Branch:** `claude/blissful-ritchie-28ojgc` must be pushed to origin first. The owner does this.
- **`SHA` (W-IND-1..4):** must be a commit with staged desktop bundle artifacts for the Windows targets. Staging comes from `desktop-bundled-release.yml` (commit build, `build_commit=<SHA>`). I could not confirm that the staged artifact exists, because the Actions API is blocked. Confirm before dispatch. The smoke fails at its validate job for any target outside the supported list.
- **Manifest (W-E2E-2):** `windows-bundle-manifest` must be a signed HTTPS manifest whose NEW side matches the ref. The owner supplies it. Do not guess a URL.
- **W-E2E-4:** runs only on a push to `wine2e/**`. It has no dispatch and no `workflow_call` from the owner's side.
- **L-E2E-2:** `ci.yaml` dispatch runs every CI lane, not only the Linux E2E cells. Use it only if the owner accepts that cost. The `ci-<ref>` group cancels any older `ci.yaml` dispatch on the same ref.
- **Not in the 20 slots, but noted:** the macOS, Windows x64 and Windows arm64 OS-test slices run only inside a full `ci.yaml` dispatch (`tests-os.yml`). There is no standalone dispatch for them.
