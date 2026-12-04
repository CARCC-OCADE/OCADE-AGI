# Petdex — Animated Pet Mascots

Browse, install, and select animated "pet" mascots from the public
petdex gallery. An installed pet
reacts to agent activity (idle, running a tool, reviewing, error, done) across
the OCADE CLI, TUI, and desktop app. This skill drives the `ocade pets` CLI
and the `display.pet` config — it does not generate sprites.

## When to Use

- The user wants a desktop/terminal mascot or asks about "pets" / petdex.
- The user wants to change, preview, or disable the active pet.
- Diagnosing why a pet isn't showing (terminal graphics support, config).

## Prerequisites

- Network access to `petdex.dev` for the gallery/manifest (read-only, no auth).
- Pillow (a core OCADE dependency) for sprite decoding — already installed.
- For full-fidelity terminal rendering: a graphics-capable terminal (kitty,
  Ghostty, WezTerm, iTerm2, or sixel). Otherwise a truecolor Unicode
  half-block fallback is used automatically.

## How to Run

Use the `terminal` tool to run `ocade pets <subcommand>`.

## Quick Reference

| Goal | Command |
| --- | --- |
| Browse the gallery | `ocade pets list` (add a substring to filter: `ocade pets list cat`) |
| List installed pets | `ocade pets list --installed` |
| Install a pet | `ocade pets install <slug>` (add `--select` to make it active) |
| Set the active pet | `ocade pets select <slug>` (omit slug for a picker) |
| Resize the pet everywhere | `ocade pets scale <factor>` (e.g. `0.5`, clamped 0.1–3.0) |
| Preview/animate in terminal | `ocade pets show [slug] [--cycle] [--state run]` |
| Disable the pet | `ocade pets off` |
| Remove a pet | `ocade pets remove <slug>` |
| Diagnose setup | `ocade pets doctor` |

## Procedure

1. Find a pet: `ocade pets list <query>` and note its `slug`.
2. Install + activate: `ocade pets install <slug> --select`.
3. Preview it: `ocade pets show` (Ctrl+C to stop).
4. Confirm setup: `ocade pets doctor` — shows the resolved pet, configured
   render mode, detected terminal graphics protocol, and effective mode.

Pets install into `<OCADE_HOME>/pets/<slug>/` (profile-aware). Selecting a pet
writes `display.pet.slug` + `display.pet.enabled` to `config.yaml`.

## Configuration

Under `display.pet` in `config.yaml`:

- `enabled` (bool) — master on/off.
- `slug` (str) — active pet; empty = first installed.
- `render_mode` — `auto` (detect) | `kitty` | `iterm` | `sixel` | `unicode` | `off`.
- `scale` (float) — on-screen size of the native 192×208 frames (default 0.33,
  clamped 0.1–3.0). One knob resizes every surface; set it with
  `ocade pets scale <factor>`, the `/pet scale` slash command, or the desktop
  Appearance slider.
- `unicode_cols` (int) — width in columns for the Unicode fallback.

## Pitfalls

- A pet only shows once one is installed AND selected (`enabled: true`).
- Inside a pipe/redirect (no TTY) terminal rendering is disabled by design.
- The petdex npm CLI installs to `~/.codex/pets`; OCADE uses its own
  profile-scoped `<OCADE_HOME>/pets/` instead — install through `ocade pets`.

## Verification

- `ocade pets doctor` reports `✓ ready` when a pet is installed, selected,
  enabled, and Pillow is importable.
