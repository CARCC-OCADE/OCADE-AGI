"""Credential-pool recovery for an auth failure (401/403) on the dispatched credential.

Each forced refresh redeems a single-use refresh token, so one entry gets a bounded number of
refreshes per auth-failure episode; past the cap a peer's rotated bearer may still be adopted, but
nothing is POSTed again and the pool rotates. An entitlement 403 is never refreshed.
"""

from __future__ import annotations

import time
from typing import Any, Optional

# Cap same-entry OAuth refreshes on a persistent auth failure, else a single-entry pool re-mints forever.
_MAX_AUTH_REFRESH_ATTEMPTS = 2
# A 401 this long after the episode's last one starts a new episode (one more refresh allowed):
# hour-long turns must still recover from a key revoked later in the same turn.
_EPISODE_IDLE_S = 120.0


def _ra():
    import run_agent
    return run_agent


def _episode(agent: Any, provider: str, entry_id: Optional[str]) -> dict[str, Any]:
    """Per-turn auth-failure state for one pool entry (the turn loop resets the map)."""
    if getattr(agent, "_auth_pool_refresh_counts", None) is None:
        agent._auth_pool_refresh_counts = {}
    now = time.monotonic()
    episode = agent._auth_pool_refresh_counts.get((provider, entry_id))
    if episode is None or now - episode["last"] > _EPISODE_IDLE_S:
        episode = agent._auth_pool_refresh_counts[(provider, entry_id)] = {"refreshes": 0}
    episode["last"] = now
    return episode


def end_auth_episodes(agent: Any) -> None:
    """A served response proves the credential authenticates, so the next 401 starts a fresh episode."""
    agent._auth_pool_refresh_counts = {}


def _entry_for(pool: Any, credential_id: Optional[str], api_key_hint: Optional[str]) -> Any:
    entries = pool.entries()
    if credential_id:
        found = next((e for e in entries if e.id == credential_id), None)
        if found is not None:
            return found
    return next((e for e in entries if api_key_hint and e.runtime_api_key == api_key_hint), None)


def recover_auth_failure(agent, pool, *, status_code, has_retried_429, error_context, api_key_hint,
                         credential_id, rotate_and_swap):
    from agent.agent_runtime_helpers import _is_entitlement_403
    log = _ra().logger
    if _is_entitlement_403(agent, status_code, error_context):
        log.info(
            "Credential %s — entitlement-shaped 403 from %s; "
            "skipping pool refresh (account lacks subscription, "
            "not a transient auth failure).", status_code if status_code is not None else "auth",
            agent.provider or "provider",
        )
        return False, has_retried_429
    provider = agent.provider
    failed = pool._identify_failed_entry(
        credential_id, api_key_hint)
    entry_id = getattr(failed, "id", None) or None
    # At the cap the pool may still adopt a bearer a peer rotated, but it never POSTs again.
    target = entry_id or credential_id
    capped = bool(target) and _episode(agent, provider, target)["refreshes"] >= _MAX_AUTH_REFRESH_ATTEMPTS
    # Refresh the entry that supplied the failing key, not current(): refreshing a healthy entry
    # burns its single-use refresh token for a failure it never had.
    refresh_kwargs = {"api_key_hint": api_key_hint}
    if entry_id or credential_id:
        refresh_kwargs["credential_id"] = entry_id or credential_id
    if capped:
        refresh_kwargs["allow_post"] = False
    refreshed = pool.try_refresh_matching(**refresh_kwargs)
    if refreshed is None:
        if capped:
            log.warning(
                "Credential auth failure persists after %s refreshes for pool entry %s — "
                "rotating to another entry, or allowing fallback to activate.",
                _MAX_AUTH_REFRESH_ATTEMPTS, entry_id or credential_id)
        label = "auth persists after refresh" if capped else "auth refresh failed"
        # Bench the capped row with the provider's reason; a row already DEAD stays DEAD.
        return (True, False) if rotate_and_swap(401, label, bench=capped) else (False, has_retried_429)
    refreshed_id = getattr(refreshed, "id", None)
    if refreshed_id is not None:
        state = _episode(agent, provider, refreshed_id)
        state["refreshes"] += 1
        if not target and state["refreshes"] > _MAX_AUTH_REFRESH_ATTEMPTS:
            return False, has_retried_429
    log.info("Credential auth failure — refreshed pool entry %s", refreshed_id or "?")
    if agent._swap_credential(refreshed) is False:
        return False, has_retried_429
    return True, has_retried_429
