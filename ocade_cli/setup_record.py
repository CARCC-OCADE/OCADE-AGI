"""Record of whether some provider can carry inference, for ``setup.status`` and ``setup.ready``.

It runs once per process on a daemon thread: at ``ocade serve`` boot, and on the gateway when the
local Desktop first connects (``tui_gateway.methods_onboarding.begin_local_desktop_boot``). For the
desktop's local backend it first records a fresh install's onboarding decision
(``onboarding_run.latch_first_install``). Then it resolves which provider carries inference, records
the answer in process memory, and tells every connected client with one ``setup.ready`` event.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import asdict, dataclass, field
from typing import Any, Optional

logger = logging.getLogger("ocade_cli.auth")

# The desktop's first ``setup.status`` waits this long for the record before falling back to a live probe.
SETUP_READY_WAIT_SECONDS = 8.0
SETUP_READY_EVENT = "setup.ready"


@dataclass(frozen=True)
class SetupRecord:
    """What the bootstrap found. One shape for every reader; no version field (renderer and backend
    ship together)."""

    provider_configured: bool      # some provider can carry inference
    inference_provider: str        # ``resolve_provider("auto")``'s answer, "" when nothing resolves
    finished_at: float = field(default_factory=time.time)

    def as_payload(self) -> dict[str, Any]:
        return asdict(self)


_lock = threading.Lock()
_record: Optional[SetupRecord] = None
_done = threading.Event()
_started = False
_settled = False  # the bootstrap recorded the install (``_settle_install``)
_resettle_lock = threading.Lock()
# ``(mtime_ns, size)`` of the files the inventory reads, taken by the inventory that built the
# current record; ``reconcile_record`` re-inventories only when they moved.
_inventory_stamp: Optional[tuple] = None
_INVENTORY_FILES = ("config.yaml", ".env", "auth.json")


def current_record() -> Optional[SetupRecord]:
    """The record, or None until the first bootstrap finishes."""
    return _record


def wait_for_record(timeout: float = SETUP_READY_WAIT_SECONDS) -> Optional[SetupRecord]:
    """Block up to ``timeout`` seconds for a bootstrap that is IN FLIGHT, then return whatever it
    produced, reconciled with any provider configured since (:func:`reconcile_record`). Returns
    None at once when no bootstrap ever started in this process (a bare ``tui_gateway`` under
    test, an old serve without the boot hook): the caller falls back to its live probe instead of
    paying the wait for nothing."""
    if not _started:
        return None
    _done.wait(timeout)
    return reconcile_record()


def reconcile_record() -> Optional[SetupRecord]:
    """Let a provider configured AFTER boot count: a record that says ``provider_configured:
    false`` is re-inventoried once ``config.yaml`` / ``.env`` / ``auth.json`` moved since the
    inventory that built it, and replaced (+ ``setup.ready``) when something now carries
    inference. A record that already says ``True`` is never re-probed, so the answer
    only moves false -> true here. Every write path that assigns the main model (the Models page,
    a picker key save) calls this for the immediate broadcast; ``setup.status`` calls it for
    writes this process never saw (``ocade setup`` / ``ocade model`` from a shell, a hand edit).
    The record is the LAUNCH profile's: a call scoped to another profile's home (a dashboard
    write with ``?profile=B``) leaves it alone, or B's providers would open the launch gate."""
    global _record
    record = _record
    if record is None or record.provider_configured:
        return record
    from ocade_constants import get_process_ocade_home, ocade_home_key
    if ocade_home_key() != ocade_home_key(get_process_ocade_home()) or _inventory_stamp == _config_stamp():
        return record
    refreshed = _build_record()
    if not refreshed.provider_configured:
        return _record
    with _lock:
        if _record is not record:  # a retry replaced it meanwhile; its inventory is newer
            return _record
        _record = refreshed
    _due_changed()
    _broadcast(refreshed)
    return refreshed


def reset_for_tests() -> None:
    global _record, _started, _settled, _inventory_stamp
    with _lock:
        _record = None
        _started = False
        _settled = False
        _inventory_stamp = None
        _done.clear()


def _config_stamp() -> tuple:
    from agent.safe_worker_policy import worker_config_snapshot
    from ocade_cli.config import get_ocade_home
    from utils import file_cache_version, file_signature
    home = get_ocade_home()
    # A worker whose config is a frozen snapshot never opens its profile's config.yaml: that entry
    # keeps file_cache_version's layout with an empty digest.
    frozen = worker_config_snapshot() is not None
    stamp = []
    for name in _INVENTORY_FILES:
        try:
            stamp.append((*file_signature((home / name).stat()), "") if frozen and name == "config.yaml"
                         else file_cache_version(home / name, always_digest=True))
        except OSError:
            stamp.append(None)
    return tuple(stamp)


def provider_configured() -> bool:
    """A key, a config pin, a sign-in or a host credential carries inference. The resolver ladder (the
    thing that picks the provider for a turn) answers."""
    return bool(_resolve_inference())


def _resolve_inference() -> str:
    from ocade_cli.auth import resolve_provider
    try:
        return str(resolve_provider("auto") or "")
    except Exception as exc:
        logger.debug("setup record: nothing carries inference (%s)", exc)
        return ""


def _build_record() -> SetupRecord:
    """One inventory pass into a record. Stamps the config files BEFORE reading them, so a write that
    lands during the inventory is seen by the next :func:`reconcile_record`."""
    global _inventory_stamp
    _inventory_stamp = _config_stamp()
    provider = _resolve_inference()
    return SetupRecord(provider_configured=bool(provider), inference_provider=provider)


def run_bootstrap(*, announce: bool = True) -> SetupRecord:
    """Record the install -> inventory -> resolve inference -> record ->
    broadcast. Idempotent per process: a second call returns the existing record. Never raises.
    ``announce=False`` skips the ``setup.ready`` event."""
    global _record, _started, _settled
    with _lock:
        if _record is not None:
            return _record
        if _started:
            _done.wait(SETUP_READY_WAIT_SECONDS)
            if _record is not None:
                return _record
        _started = True

    settled = _settle_install()
    record = _build_record()
    with _lock:
        _record, _settled = record, settled
        _done.set()
    if announce:
        _broadcast(record)
    return record


def _settle_install() -> bool:
    """Record a fresh install; True unless that failed. A failure is logged: onboarding.state still
    answers live, and the record still says who carries inference."""
    try:
        from ocade_cli.onboarding_run import latch_first_install
        from ocade_cli.process_identity import serves_local_desktop_now
        if serves_local_desktop_now():
            latch_first_install()
    except Exception:
        logger.warning("onboarding: could not record the first-install decision", exc_info=True)
        return False
    return True


def resettle_after_failed_boot() -> None:
    """The local Desktop connected again to a process whose bootstrap could not settle the install:
    try those steps again and rebuild the record when they pass. Nothing before the bootstrap
    finished or once it settled."""
    global _settled
    with _lock:
        unsettled = _record is not None and not _settled
    if not unsettled or not _resettle_lock.acquire(blocking=False):  # one retry at a time
        return
    try:
        if _settle_install():
            with _lock:
                _settled = True
            refresh_record()
    finally:
        _resettle_lock.release()


def refresh_record(*, announce: bool = True) -> Optional[SetupRecord]:
    """Rebuild the launch profile's record after the install was settled, so
    ``setup.status`` and the ``setup.ready`` listeners move with it. None before the first bootstrap."""
    global _record
    if _record is None:
        return None
    record = _build_record()
    with _lock:
        _record = record
    _due_changed()
    if announce:
        _broadcast(record)
    return record


def _due_changed() -> None:
    from ocade_cli import onboarding_due

    onboarding_due.invalidate()


def _broadcast(record: SetupRecord) -> None:
    try:
        from tui_gateway.server import _broadcast_global_event
        _broadcast_global_event(SETUP_READY_EVENT, record.as_payload())
    except Exception as exc:  # no serve process (plain CLI): nobody to tell
        logger.debug("setup.ready not broadcast: %s", exc)


def start_background_bootstrap() -> threading.Thread:
    """Run on a daemon thread so the inventory never delays the socket."""
    from agent.memory_provider import spawn_context_thread

    thread = spawn_context_thread(run_bootstrap, name="setup-record")
    thread.start()
    return thread
