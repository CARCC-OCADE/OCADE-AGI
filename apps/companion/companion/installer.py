"""Installer step: makes sure the engine exists by running the repository's own installer.

The companion does not carry its own copy of the install logic. ``scripts/install.sh`` and
``scripts/install.ps1`` do the work; this module only builds the command, checks that the engine is
already on PATH, and runs (or, with ``dry_run``, prints) the plan.
"""

import json
import shutil
import subprocess
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

CHANNELS = frozenset({"stable", "main"})
ENGINE_EXECUTABLE = "ocade"
INSTALL_TIMEOUT_SECONDS = 3600  # a first install fetches dependencies; an hour without an answer is a hang
# Worded conditionally: the same exit code also follows a timeout, where the policy is not the cause.
POLICY_HINT = (
    "The Windows install failed (exit code {code}). If PowerShell refused to run the install script "
    "because of its execution policy, the error above says so. docs/companion/limitations.md, section 2 "
    "(Windows execution policy), explains the policy and the per-user setting you can change. "
    "The companion does not change the policy."
)


@dataclass(frozen=True)
class InstallPlan:
    argv: tuple[str, ...]
    description: str
    windows: bool = False

    def as_json(self) -> str:
        return json.dumps({"argv": list(self.argv), "description": self.description}, indent=2)


def engine_on_path(which: Callable[[str], str | None] = shutil.which) -> bool:
    return which(ENGINE_EXECUTABLE) is not None


def plan_install(*, platform: str, repo_root: Path, channel: str = "stable") -> InstallPlan:
    """The command that installs or updates the engine on ``platform`` (``windows`` or posix)."""
    if channel not in CHANNELS:
        raise ValueError(f"channel must be one of {sorted(CHANNELS)}")
    if platform == "windows":
        script = repo_root / "scripts" / "install.ps1"
        argv = ("powershell", "-NoProfile", "-File", str(script),
                "-Channel", channel, "-NonInteractive")
    else:
        script = repo_root / "scripts" / "install.sh"
        argv = ("bash", str(script), "--channel", channel, "--non-interactive")
    return InstallPlan(argv=argv, description=f"run {script.name} on channel {channel}",
                       windows=platform == "windows")


def run_install(plan: InstallPlan, *, dry_run: bool = False,
                runner: Callable[[Sequence[str]], int] | None = None) -> int:
    """Run the plan and return its exit code. A dry run prints the plan and runs nothing."""
    if dry_run:
        print(plan.as_json())
        return 0
    if runner is None:
        def runner(argv: Sequence[str]) -> int:
            try:
                return subprocess.run(list(argv), check=False, timeout=INSTALL_TIMEOUT_SECONDS).returncode
            except subprocess.TimeoutExpired:
                print(f"installer did not finish within {INSTALL_TIMEOUT_SECONDS} seconds")
                return 124
    code = runner(plan.argv)
    if code != 0 and plan.windows:
        print(POLICY_HINT.format(code=code))
    return code
