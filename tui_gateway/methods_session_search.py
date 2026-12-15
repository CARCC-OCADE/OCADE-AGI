"""Cross-session message search for the TUI's ``/search`` (``session.search``).

A store-wide read of the profile the caller names: it runs the same FTS route the ``session_search``
tool gives the model (``persistence.search.search_messages``), restricted to prompts and replies, and
never returns rows from the internal sources or delegate children (the same set the model's
session_search hides). Hits carry the session they
belong to so the client can resume it; the match markers ``>>>`` / ``<<<`` stay in the snippet for the
client to render.
"""

import sqlite3

from .method_ctx import HandlerRegistry, bind_module

_registry = HandlerRegistry()
method = _registry.method

_DEFAULT_LIMIT = 20
_MAX_LIMIT = 50
_HIT_FIELDS = ("id", "session_id", "role", "snippet", "timestamp", "source", "session_started")
# Human-facing listings hide the workers and one-shot runs; delegate children are not conversations.
_EXCLUDED_SOURCES = ("kanban", "oneshot", "subagent", "tool")


def _hit_row(hit, title_of) -> dict:
    session_id = hit.session_id
    return {
        "message_id": int(hit.message_id) if hit.message_id is not None else None,
        "session_id": str(session_id) if session_id is not None else None,
        "title": (title_of(session_id) or "") if session_id is not None else "",
        "role": hit.role,
        "snippet": hit.snippet,
        "timestamp": hit.timestamp,
        "source": hit.source,
        "session_started": hit.session_started,
    }


@method("session.search")
def _(rid, params: dict) -> dict:
    from persistence.conversation.search import SearchSort
    from persistence.core.errors import PersistenceError

    query = str(params.get("query") or "").strip()
    if not query:
        return _ok(rid, {"query": "", "hits": []})
    try:
        limit = int(params.get("limit") or _DEFAULT_LIMIT)
    except (TypeError, ValueError):
        limit = _DEFAULT_LIMIT
    limit = min(max(limit, 1), _MAX_LIMIT)
    with _profile_db(params) as db, _persistence_for(db) as persistence:
        if persistence is None:
            return _db_unavailable_error(rid, code=5006)
        try:
            hits = persistence.search.search_messages(
                query, role_filter=("user", "assistant"), exclude_sources=list(_EXCLUDED_SOURCES),
                limit=limit, sort=SearchSort.NEWEST, fields=_HIT_FIELDS)
            rows = [_hit_row(hit, persistence.sessions.get_title) for hit in hits]
        except (PersistenceError, sqlite3.Error, OSError, ValueError, RuntimeError) as exc:
            return _err(rid, 5006, f"session search failed: {exc}")
    return _ok(rid, {"query": query, "hits": rows})


def register(server) -> None:
    bind_module(globals(), server, skip=("_",))
