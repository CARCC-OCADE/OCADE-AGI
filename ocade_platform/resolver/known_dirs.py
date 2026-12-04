"""Directories where tools install outside PATH, grouped by the ecosystem that owns them.

Every table in Ocade lives here. A directory literal outside this module fails the ratchet in
`tests/test_managed_runtime_resolution.py`. Each table is empty on an OS where the ecosystem
does not install there, so callers compose tables without OS branches.
"""

from __future__ import annotations

import sys

_POSIX = sys.platform != "win32"
_WIN = sys.platform == "win32"


def homebrew_dirs() -> tuple[str, ...]:
    return ("/opt/homebrew/bin", "/usr/local/bin") if sys.platform == "darwin" else ()


def user_local_bin() -> tuple[str, ...]:
    return ("~/.local/bin",) if _POSIX else ("%USERPROFILE%/.local/bin",)


def rust_tool_dirs() -> tuple[str, ...]:
    return ("~/.cargo/bin",) if _POSIX else ("%USERPROFILE%/.cargo/bin",)


def node_tool_dirs() -> tuple[str, ...]:
    return ("~/.npm-global/bin", "~/.bun/bin", "~/.volta/bin") if _POSIX else ("%APPDATA%/npm", "%USERPROFILE%/.bun/bin", "%LOCALAPPDATA%/Volta/bin")


def ocade_vendored_dirs() -> tuple[str, ...]:
    return ("~/.ocade/bin",) if _POSIX else ("%USERPROFILE%/.ocade/bin",)


def machine_marker_files() -> tuple[str, ...]:
    """Where Ocade records that this OS user has used it. No Ocade data-dir setting moves these.
    The first entry is the one written; the rest are read too (Windows: MSIX builds that ran with
    filesystem virtualisation wrote under the package's LocalCache)."""
    if _WIN:
        return ("%LOCALAPPDATA%/Carcc/.machine",
                "%LOCALAPPDATA%/Packages/CARCC*_*/LocalCache/Local/Carcc/.machine")
    if sys.platform == "darwin":
        return ("~/Library/Application Support/Carcc/.machine",)
    return ("$XDG_STATE_HOME/carcc/.machine", "~/.local/state/carcc/.machine")


def ocade_home_globs() -> tuple[str, ...]:
    """Every place a Ocade data root can sit by default: suffixed channel roots, the legacy Windows
    root, and the per-package roots of MSIX builds that ran with filesystem virtualisation."""
    if _WIN:
        return ("%LOCALAPPDATA%/ocade*", "%USERPROFILE%/.ocade",
                "%LOCALAPPDATA%/Packages/CARCC*_*/LocalCache/Local/ocade*")
    return ("~/.ocade*",)


def gateway_service_definition_globs() -> tuple[str, ...]:
    """This OS user's gateway service definitions, each naming the OCADE_HOME it serves."""
    if _WIN:
        return ("%APPDATA%/Microsoft/Windows/Start Menu/Programs/Startup/Ocade_Gateway*",)
    if sys.platform == "darwin":
        return ("~/Library/LaunchAgents/ai.ocade.gateway*.plist",)
    return ("$XDG_CONFIG_HOME/systemd/user/ocade-gateway*.service", "~/.config/systemd/user/ocade-gateway*.service")


def system_gateway_service_definition_globs() -> tuple[str, ...]:
    """Machine-wide gateway services. Each runs as the account its ``User=`` names (root when none)."""
    return ("/etc/systemd/system/ocade-gateway*.service",) if _POSIX and sys.platform != "darwin" else ()


def mac_privacy_protected_dirs() -> tuple[str, ...]:
    """Folders macOS guards with a permission prompt (TCC); opening anything inside raises it."""
    if sys.platform != "darwin":
        return ()
    return ("~/Documents", "~/Desktop", "~/Downloads", "~/Library/Mobile Documents")  # windows-footgun: ok — macOS only


def windows_user_program_dirs() -> tuple[str, ...]:
    if not _WIN:
        return ()
    return (
        "%LOCALAPPDATA%/Programs",
        "%USERPROFILE%/scoop/shims",
        "%LOCALAPPDATA%/Microsoft/WinGet/Links",
    )


def visual_studio_installer_dirs() -> tuple[str, ...]:
    """Where the Visual Studio installer puts vswhere.exe; it is never on PATH."""
    return ("%ProgramFiles(x86)%/Microsoft Visual Studio/Installer",) if _WIN else ()


def mac_application_dirs() -> tuple[str, ...]:
    return ("/Applications", "~/Applications") if sys.platform == "darwin" else ()


def flatpak_export_dirs() -> tuple[str, ...]:
    """Where flatpak links each installed app's launcher, named by its app id (system, then per-user)."""
    return ("/var/lib/flatpak/exports/bin", "~/.local/share/flatpak/exports/bin") if sys.platform.startswith("linux") else ()


def snap_bin_dirs() -> tuple[str, ...]:
    return ("/snap/bin",) if sys.platform.startswith("linux") else ()
