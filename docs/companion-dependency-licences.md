# Companion dependency licences

Scope: every dependency declared in `apps/companion/pyproject.toml`, plus the transitive packages that
the companion's runtime and its build pull in. Read from the packages' installed metadata and licence
files, not from memory.

**How this was read (2026-12-10):** a throwaway venv outside the repository was populated from PyPI as
environment setup, using the pyproject version ranges (`httpx`, `keyring`, `pytest`, `pystray`, `Pillow`,
`pyinstaller`). The installed distributions' `METADATA` was read, and their licence file names were
listed. The licence file contents were read only where this doc says so. The tests make no network calls.
`hatchling` (the build backend) was not installed and is marked **to verify**. Versions below are the
ones installed in that venv; the pyproject ranges are the declared policy.

"Ships" means the package's code ends up inside the companion's PyInstaller executable (`apps/companion/build.py`).
The build bundles what the companion imports at module level and the tray hidden imports
(`pystray._xorg`, `pystray._darwin`, `pystray._win32`), plus what those import in turn.

## Runtime dependencies (`[project] dependencies`)

| Package (range) | Installed for check | Licence | Upstream | Ships in installer |
|---|---|---|---|---|
| `httpx>=0.28.1,<1` | 0.29.0 | BSD-3-Clause | https://github.com/encode/httpx | Yes. Imported by `__main__`, `controller`, `engine`, `pairing`, `queue`, `relay`, `supervisor`. |
| `keyring>=25.7.0,<26` | 25.7.0 | MIT | https://github.com/jaraco/keyring | Yes. Imported by `token_store` and `controller`. |

Transitive runtime packages of `httpx`:

| Package | Version | Licence | Upstream | Ships |
|---|---|---|---|---|
| httpcore | 1.0.9 | BSD-3-Clause | https://www.encode.io/httpcore | Yes (httpx imports it) |
| h11 | 0.16.0 | MIT | https://github.com/python-hyper/h11 | Yes |
| anyio | 4.16.0 | MIT | https://anyio.readthedocs.io | Yes |
| idna | 3.21 | BSD-3-Clause | https://github.com/kjd/idna | Yes |
| certifi | 2026.11.20 | MPL-2.0 (file-level copyleft) | https://github.com/certifi/python-certifi | Yes (CA bundle for TLS). **To verify** that its licence file is carried into the bundle; PyInstaller does not copy dist-info unless told to. |

Transitive runtime packages of `keyring` on Linux (pulled by keyring's Linux requirements):

| Package | Version | Licence | Upstream | Ships |
|---|---|---|---|---|
| SecretStorage | 3.5.0 | BSD-3-Clause | https://github.com/mitya57/secretstorage | **To verify.** Loaded by keyring through entry points, so PyInstaller only includes it if its import is found by static analysis. Check `apps/companion/build/pyinstaller/ocade-companion/warn-ocade-companion.txt` after a build. |
| jeepney | 0.9.0 | MIT | https://gitlab.com/takluyver/jeepney | **To verify**, as for SecretStorage. |
| cryptography | 51.0.1 | Apache-2.0 OR BSD-3-Clause | https://cryptography.io | **To verify**, as for SecretStorage (a dependency of SecretStorage). |
| cffi, pycparser | 2.1.1, 3.12 | cffi: metadata says MIT-0 (licence file not read, to verify); pycparser: BSD-3-Clause (metadata) | https://cffi.readthedocs.io, https://github.com/eliben/pycparser | **To verify**, as for cryptography. |
| jaraco.classes, jaraco.functools, jaraco.context | 3.4.0, 4.6.0, 6.1.2 | MIT | https://github.com/jaraco | Yes, keyring imports them. |

## Optional `tray` extra (bundled in the tray build)

| Package (range) | Installed for check | Licence | Upstream | Ships in installer |
|---|---|---|---|---|
| `pystray>=0.19.5,<1` | 0.19.5 | **LGPL-3.0** (metadata `License: LGPLv3`) | https://github.com/moses-palmer/pystray | Yes. Imported lazily by `tray.py`; the build hidden-imports its backend for the target platform. Licence texts `COPYING` and `COPYING.LGPL` are copied into `licenses/`. |
| `Pillow>=13.0.0,<14` | 13.0.0 | MIT-CMU (metadata `License-Expression`) | https://github.com/python-pillow/Pillow | Yes. Imported lazily by `tray.py` (tray icon image). Wheels bundle native libraries under their own licences; **to verify** which, from the wheel's licence files. |

Transitive of `pystray` on Linux:

| Package | Version | Licence | Upstream | Ships in installer |
|---|---|---|---|---|
| **python-xlib** | 0.33 | **LGPL** (metadata `License: LGPLv2+`; the licence file is the LGPL-2.1 text) | https://github.com/python-xlib/python-xlib | Yes, on the Linux tray build: `pystray._xorg` imports `Xlib`. Licence file `LICENSE` is copied into `licenses/` as `python-xlib-0.33-LICENSE`. |

## Build and development only (not in the executable's code)

| Package (range) | Installed for check | Licence | Upstream | Ships |
|---|---|---|---|---|
| `pyinstaller>=6.11,<7` | 6.22.3 | GPL-2.0-or-later with the PyInstaller bootloader exception (metadata) | https://pyinstaller.org | No, as a library. The bootloader inside the executable is covered by the exception. |
| pyinstaller-hooks-contrib | 2026.11 | Apache-2.0 and GPL-2.0 (classifiers; licence file `LICENSE`) | https://github.com/pyinstaller/pyinstaller-hooks-contrib | No |
| altgraph | 0.17.5 | MIT | https://altgraph.readthedocs.io | No |
| `pytest>=8.3,<9` | 8.4.2 | MIT | https://pytest.org | No |
| `hatchling>=1.25,<2` (build backend) | not installed | **to verify** | https://github.com/pypa/hatch | No |

## Other components inside the executable

- **CPython runtime** (PSF-2.0): the PyInstaller executable embeds the Python interpreter.
  **To verify** the exact licence file to ship with the executable; none is written by `build.py` yet.

## LGPL notices

`pystray` (LGPL-3.0) and `python-xlib` (LGPL, licence file is LGPL-2.1) are LGPL-licensed and are
bundled in the Linux tray build. Each build writes:

- `licenses/pystray-<version>-COPYING` and `licenses/pystray-<version>-COPYING.LGPL`;
- `licenses/python-xlib-<version>-LICENSE`;
- `SOURCE-OFFER.txt`, naming each component, its version, its licence, its upstream source URL and the
  companion's repository (`https://github.com/CARCC-OCADE/OCADE-AGI`).

`build.py` reads the licence files from the installed distributions. If an installed LGPL package has
no licence file, the build fails rather than ship it without its text. A package that is not installed
is not bundled, so it gets no notice. The build machine is therefore what decides what is bundled.

## Items to verify before a release

1. Install `hatchling` and read its licence (not installed when this doc was written).
2. Check `apps/companion/build/pyinstaller/ocade-companion/warn-ocade-companion.txt` after a real build to confirm which keyring
   backend modules (SecretStorage, jeepney, cryptography) were bundled.
3. Confirm the Pillow wheel's bundled native library licences for the target platforms.
4. Confirm the CPython licence file to ship with the executable.
5. Confirm that the executable carries the licence file of every bundled package, certifi and the
   Pillow wheel's native libraries included. `build.py` writes only the LGPL texts.
6. Re-run the metadata read after any pyproject range change.
