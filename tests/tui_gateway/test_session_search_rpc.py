"""``session.search`` (the TUI's ``/search``): a store-wide full-text search over prompts and replies.

Behaviour contract: a hit names the session it belongs to (so the client can resume it), only prompts
and replies are searched, internal sources never appear, and a search reads only the profile it names.
"""
import pytest


@pytest.fixture
def home(tmp_path, monkeypatch):
    from tui_gateway import server
    launch = tmp_path / "root"
    launch.mkdir()
    monkeypatch.setenv("OCADE_HOME", str(launch))
    monkeypatch.setattr(server, "_ocade_home", launch)
    monkeypatch.setattr(server, "_db", None)
    return server, launch


def _seed(home_dir, sid, source, title, *messages):
    from persistence_assembly import open_persistence, profile_scope
    from tests.fixtures.storage_seed import seed_messages, seed_session
    with open_persistence(profile_scope(home=home_dir)) as db:
        seed_session(db, sid, source, title=title)
        seed_messages(db, sid, *messages)


def test_hits_name_their_session_and_exclude_internal_and_delegate_sources(home):
    server, launch = home
    _seed(launch, "chat-1", "cli", "Launch notes",
          {"role": "user", "content": "draft the rollout checklist"},
          {"role": "assistant", "content": "Here is the rollout checklist for Monday."})
    _seed(launch, "kanban-1", "kanban", "Board task", {"role": "assistant", "content": "rollout checklist from a board"})
    _seed(launch, "child-1", "subagent", "Delegate", {"role": "assistant", "content": "rollout checklist from a child"})

    result = server._methods["session.search"]("r1", {"query": "rollout checklist"})["result"]

    assert result["query"] == "rollout checklist"
    assert {hit["session_id"] for hit in result["hits"]} == {"chat-1"}  # kanban and delegate children stay out
    assert {hit["role"] for hit in result["hits"]} <= {"user", "assistant"}
    top = result["hits"][0]
    assert top["title"] == "Launch notes"
    assert "rollout" in top["snippet"].lower()


def test_blank_query_and_no_match_return_no_hits(home):
    server, launch = home
    _seed(launch, "chat-1", "cli", "T", {"role": "user", "content": "hello there"})

    assert server._methods["session.search"]("r1", {"query": "   "})["result"] == {"query": "", "hits": []}
    assert server._methods["session.search"]("r2", {"query": "zzqq-absent"})["result"]["hits"] == []


def test_limit_is_clamped_to_a_positive_bound(home):
    server, launch = home
    _seed(launch, "chat-1", "cli", "T", *[{"role": "user", "content": f"needle number {n}"} for n in range(3)])

    one = server._methods["session.search"]("r1", {"query": "needle", "limit": 1})["result"]
    garbage = server._methods["session.search"]("r2", {"query": "needle", "limit": "nope"})["result"]
    assert len(one["hits"]) == 1
    assert len(garbage["hits"]) == 3


def test_search_reads_the_named_profile_only(home, tmp_path):
    server, launch = home
    bee = launch / "profiles" / "bee"
    bee.mkdir(parents=True)
    _seed(launch, "launch-sid", "cli", "L", {"role": "user", "content": "launchside secret phrase"})
    _seed(bee, "bee-sid", "cli", "B", {"role": "user", "content": "beeside secret phrase"})

    hits = server._methods["session.search"]("r1", {"query": "secret phrase", "profile": "bee"})["result"]["hits"]

    assert [hit["session_id"] for hit in hits] == ["bee-sid"]
