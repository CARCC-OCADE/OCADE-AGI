"""Startup gate for an external cron fire (the ``cron-fire`` control-socket verb, ``gateway/cron_fire.py``).

A host that stops the guest on sleep wakes the agent FOR the fire, so the fire arrives in the first second
of a cold boot. The control socket answers before the gateway has published any adapter into
``runner.adapters`` (an adapter is registered only after its ``connect()`` returns), so a fire taken then
ran its job with no live adapters and a relay-fronted platform failed with "has no live gateway transport"
(the result was lost). Wait for the gateway to finish starting instead.
"""

from __future__ import annotations

from typing import Any, Optional

# How long a fire may spend in the handler (token verify included) before a still-starting gateway is
# refused as retryable. Kept under the dashboard forwarder's 10s timeout: past it the caller sees a 503 while
# this handler still runs the job, and the retry would run it twice.
FIRE_STARTUP_WAIT_SECONDS = 7.0


def runner_is_draining(runner: Any) -> bool:
    """Whether ``runner`` refuses new work (an in-process drain, or one an external supervisor started)."""
    return bool(getattr(runner, "_draining", False) or getattr(runner, "_external_drain_active", False))


def startup_verdict(runner: Any) -> Optional[bool]:
    """True once ``runner`` finished starting (``_running``: every platform connect attempted and its
    adapters published), False while it drains (refuse; a restart keeps ``_running`` True and a stop
    mid-boot never sets it), None while it is still starting."""
    if runner_is_draining(runner):
        return False
    return True if getattr(runner, "_running", True) else None
