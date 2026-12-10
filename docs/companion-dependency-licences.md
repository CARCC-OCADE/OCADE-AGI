# Companion dependency licences

Scope: `apps/companion/pyproject.toml` at `baf5e195` (branch `claude/cool-carson-2yhcaz`).
Covers the runtime dependencies and the `tray`, `build` and `dev` extras, with transitive
dependencies. Windows- and macOS-only requirements are included.

Allowed licences: MIT, BSD, Apache-2.0, ISC, PSF, MPL-2.0. Anything else is flagged.

## Method

- Clean virtualenvs on Python 3.11 (the lower bound of `requires-python`) and 3.13, each with
  `apps/companion[tray,build,dev]` installed. The 3.11 set is a superset of 3.13, so it is the
  union reported here.
- Licence fields come from installed metadata (`importlib.metadata`, cross-checked with
  `pip-licenses`). Where the metadata field was empty, the shipped LICENSE file was read.
- Windows and macOS requirements were not installed here. Their licence fields come from the
  wheel METADATA of the matching platform wheels.
- Packages used only by the Python 3.11 resolution (`importlib_metadata`, `zipp`,
  `lazy-importer`, `backports.tarfile`) are marked in the table.

## Summary

- 40 packages: 33 on Linux, plus 7 that apply only on Windows or macOS.
- 6 flagged (see below). None is in the `httpx` path. `cffi` is pulled in on Linux through
  `keyring`, `SecretStorage` and `cryptography`.
- Shipped with a frozen tray build: `pystray`, `pillow`, `python-xlib` (Linux only).
- Build-only: `pyinstaller`, `pyinstaller-hooks-contrib`.

## Table

| # | Package | Version | Licence (as declared) | Allowed | Pulled in by | Platform |
|---|---|---|---|---|---|---|
| 1 | httpx | 0.29.0 | BSD-3-Clause | yes | direct (runtime) | all |
| 2 | keyring | 25.7.0 | MIT | yes | direct (runtime) | all |
| 3 | anyio | 4.16.0 | MIT | yes | httpx | all |
| 4 | certifi | 2026.11.20 | MPL-2.0 | yes | httpx, httpcore | all |
| 5 | httpcore | 1.0.9 | BSD-3-Clause | yes | httpx | all |
| 6 | h11 | 0.16.0 | MIT | yes | httpcore | all |
| 7 | idna | 3.21 | BSD-3-Clause | yes | httpx, anyio | all |
| 8 | typing_extensions | 4.16.0 | PSF-2.0 | yes | anyio | all |
| 9 | jaraco.classes | 3.4.0 | MIT (metadata empty; LICENSE read) | yes | keyring | all |
| 10 | jaraco.context | 6.1.2 | MIT | yes | keyring | all |
| 11 | jaraco.functools | 4.6.0 | MIT | yes | keyring | all |
| 12 | more-itertools | 11.2.1 | MIT | yes | jaraco.classes, jaraco.functools | all |
| 13 | backports.tarfile | 1.2.0 | MIT (metadata empty; LICENSE read) | yes | jaraco.context (Python < 3.12) | all |
| 14 | importlib_metadata | 10.2.0 | Apache-2.0 | yes | keyring (Python < 3.12) | all |
| 15 | zipp | 4.1.2 | MIT | yes | importlib_metadata | all |
| 16 | lazy-importer | 0.1.0 | Apache-2.0 | yes | importlib_metadata | all |
| 17 | jeepney | 0.9.0 | MIT | yes | keyring, SecretStorage | Linux |
| 18 | SecretStorage | 3.5.0 | BSD-3-Clause | yes | keyring | Linux |
| 19 | cryptography | 51.0.1 | Apache-2.0 OR BSD-3-Clause | yes | SecretStorage | Linux |
| 20 | cffi | 2.1.1 | **MIT-0** | **FLAG** | cryptography | Linux |
| 21 | pycparser | 3.12 | BSD-3-Clause | yes | cffi | Linux |
| 22 | pystray | 0.19.5 | **LGPL-3.0** | **FLAG** | tray extra | all |
| 23 | pillow | 13.0.0 | **MIT-CMU** | **FLAG** | tray extra (pystray) | all |
| 24 | python-xlib | 0.33 | **LGPL-2.0-or-later** | **FLAG** | pystray | Linux |
| 25 | six | 1.17.0 | MIT | yes | pystray, python-xlib | all |
| 26 | pyinstaller | 6.22.3 | **GPL-2.0-or-later with bootloader exception** | **FLAG** | build extra | all |
| 27 | pyinstaller-hooks-contrib | 2026.11 | **GPL-2.0-or-later (most hooks); Apache-2.0 (runtime hooks)** | **FLAG** | pyinstaller | all |
| 28 | altgraph | 0.17.5 | MIT | yes | pyinstaller | all |
| 29 | packaging | 26.4 | Apache-2.0 OR BSD-2-Clause | yes | pytest, pyinstaller | all |
| 30 | pefile | 2024.8.26 | MIT | yes | pyinstaller | Windows |
| 31 | pywin32-ctypes | 0.2.3 | BSD-3-Clause | yes | keyring, pyinstaller | Windows |
| 32 | macholib | 1.16.4 | MIT | yes | pyinstaller | macOS |
| 33 | pyobjc-core | 13.1 | MIT | yes | pyobjc-framework-Quartz | macOS |
| 34 | pyobjc-framework-Quartz | 13.1 | MIT | yes | pystray | macOS |
| 35 | pyobjc-framework-Cocoa | 13.1 | MIT | yes | pyobjc-framework-Quartz | macOS |
| 36 | pytest | 8.4.2 | MIT | yes | dev extra | all |
| 37 | iniconfig | 2.3.1 | MIT | yes | pytest | all |
| 38 | pluggy | 1.7.0 | MIT | yes | pytest | all |
| 39 | Pygments | 2.21.0 | BSD-2-Clause | yes | pytest | all |
| 40 | colorama | 0.4.6 | BSD (classifier) | yes | pytest | Windows |

## Flags

- **pystray 0.19.5 (LGPL-3.0)**, tray extra. Weak copyleft. Bundling it in a frozen binary
  carries LGPL obligations (source or relinkability for pystray). Needs a licence review before
  a tray build ships.
- **python-xlib 0.33 (LGPL-2.0-or-later)**, Linux tray only. Same obligations as pystray.
- **pyinstaller 6.22.3 (GPL-2.0-or-later with bootloader exception)**, build only. The exception
  covers distributing its output. Not part of the app's runtime.
- **pyinstaller-hooks-contrib 2026.11 (GPL-2.0-or-later for most hooks, Apache-2.0 for runtime
  hooks)**, build only. Same as pyinstaller.
- **pillow 13.0.0 (MIT-CMU / HPND)**. Permissive, but not literally MIT. Add to the allow list
  if approved.
- **cffi 2.1.1 (MIT-0)**, Linux keyring path. Permissive, no attribution required. Not literally
  MIT. Add to the allow list if approved.

Flagged count: 6 (pystray, pillow, python-xlib, cffi, pyinstaller, pyinstaller-hooks-contrib).

## Reproduce

```
python3.11 -m venv ENV && ENV/bin/pip install "apps/companion[tray,build,dev]" pip-licenses
ENV/bin/pip-licenses --with-urls
```

Windows and macOS rows: `pip download --no-deps --only-binary=:all: --platform <tag>
--python-version 3.13 <package>` and read `METADATA` from the wheel.
