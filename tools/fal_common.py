"""Shared FAL.ai SDK plumbing: lazy import, the direct client, queue waiting.

* :func:`import_fal_client` — lazy import + ``pm.ensure_import`` so
  ``fal_client`` isn't pulled at cold start (it added ~64 ms per CLI
  invocation when imported eagerly).
* :func:`direct_fal_client` — the direct-key ``SyncClient`` for the active
  profile, shared by the image tool and the video plugin. Its per-profile
  cache lives here; it is keyed on the ``fal_client`` module the caller
  passes in, so a test that replaces that module still gets a fresh client.
* :func:`wait_fal_queue_result` — the queue wait with a sane status-poll cadence.
"""

from __future__ import annotations

import threading
from typing import Any

# Queue status poll cadence. ``handle.get()`` polls every 0.1 s (+RTT): one 12 s image cost
# ~208 requests/min. 2 s is ~25 requests/min per job for at most +2 s latency per job.
FAL_QUEUE_POLL_SECONDS = 2.0


def wait_fal_queue_result(handle: Any, *, interval: float = FAL_QUEUE_POLL_SECONDS) -> Any:
    """``handle.get()`` without the SDK's 0.1 s status poll: drain ``iter_events`` at ``interval``,
    then ``get()`` sees Completed on its first status check and fetches the result."""
    for _ in handle.iter_events(with_logs=False, interval=interval):
        pass
    return handle.get()


def import_fal_client() -> Any:
    """Import ``fal_client`` (via ``pm`` when available) and return
    the module reference.

    Callers cache the result on their own module global so tests can monkeypatch it.
    """
    try:
        from pm import ensure_import as _lazy_ensure
    except ImportError:
        # pm itself unavailable (externally-managed env, partial install) —
        # the plain import below is the authority on availability.
        pass
    else:
        try:
            _lazy_ensure("fal")
        except ImportError:
            pass  # same authority rule: let the plain import decide
        except Exception as exc:
            raise ImportError(str(exc))
    import fal_client  # type: ignore  # noqa: WPS433 — intentionally lazy
    return fal_client


# Profile home key -> (fal_client module, FAL_KEY, SyncClient).
_direct_clients: dict[str, tuple[Any, str, Any]] = {}
_direct_clients_lock = threading.Lock()


def direct_fal_client(fal_client: Any) -> Any:
    """A ``fal_client.SyncClient`` built with the active profile's own ``FAL_KEY``.

    Never the module-level ``fal_client.submit``: it is one process-wide ``SyncClient()`` that reads
    ``os.environ`` on first use and keeps that key, so a routed profile's request went out signed
    with the launch profile's key. One client per profile home, keyed like the routed Bedrock and
    Entra clients and rebuilt when that profile's key (or the ``fal_client`` module, which tests
    replace) changes, so its ``httpx.Client`` is not leaked per call. A replaced client is not
    closed: a result wait that started before a key rotation still polls through it."""
    from ocade_constants import ocade_home_key
    from tools.tool_backend_helpers import fal_key
    key = fal_key()
    if not key:
        raise ValueError("FAL_KEY is not set")
    home = ocade_home_key()
    with _direct_clients_lock:
        cached = _direct_clients.get(home)
        if cached is None or cached[0] is not fal_client or cached[1] != key:
            cached = _direct_clients[home] = (fal_client, key, fal_client.SyncClient(key=key))
        return cached[2]


def _require(value: Any, what: str) -> Any:
    if value is None:
        raise RuntimeError(f"{what} is required for managed FAL gateway mode")
    return value


