"""Permission gate and kill switch.

Three rules, in this order:

1. The kill switch refuses everything: no task is admitted and every approval is denied.
2. A capability that is not on the allowlist is denied, for tasks and for approvals.
3. Pause withholds approvals: while paused, no answer is sent and the approval waits for resume.

The gate never grants ``session`` or ``always``; an admitted approval is ``once``.
"""

import time
from dataclasses import dataclass
from pathlib import Path

from companion.engine import ApprovalChoice

KILL_SWITCH_FILE = "KILL_SWITCH"


@dataclass(frozen=True)
class CapabilityPolicy:
    allowed: frozenset[str]

    def allows(self, capability: str) -> bool:
        return capability in self.allowed


@dataclass(frozen=True)
class Verdict:
    allowed: bool
    reason: str = ""


class KillSwitch:
    """A marker file in the companion dir. Its presence is the switch; a file survives a restart."""

    def __init__(self, directory: Path) -> None:
        self._path = directory / KILL_SWITCH_FILE

    def engaged(self) -> bool:
        return self._path.exists()

    def engage(self) -> None:
        self._path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        self._path.write_text(f"engaged {int(time.time())}\n", encoding="utf-8")

    def release(self) -> None:
        self._path.unlink(missing_ok=True)


class PermissionGate:
    def __init__(self, policy: CapabilityPolicy, kill_switch: KillSwitch) -> None:
        self._policy = policy
        self._kill = kill_switch

    @property
    def kill_engaged(self) -> bool:
        return self._kill.engaged()

    def admit_task(self, capability: str) -> Verdict:
        if self._kill.engaged():
            return Verdict(False, "kill_switch_engaged")
        if not self._policy.allows(capability):
            return Verdict(False, "capability_not_allowed")
        return Verdict(True)

    def approval_choice(self, *, capability: str, paused: bool) -> ApprovalChoice | None:
        """The answer to send for an approval, or None to withhold it (paused)."""
        if self._kill.engaged() or not self._policy.allows(capability):
            return "deny"
        if paused:
            return None
        return "once"
