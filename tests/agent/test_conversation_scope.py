"""Tests for agent.conversation_scope: the ambient conversation id and its propagation."""

from __future__ import annotations

from agent.conversation_scope import (
    get_conversation_context,
    reset_conversation_context,
    set_conversation_context,
)


def test_ambient_context_set_none_clears():
    """set_conversation_context(None) publishes no conversation (and coerces '')."""
    for empty in (None, ""):
        token = set_conversation_context(empty)
        try:
            assert get_conversation_context() is None
        finally:
            reset_conversation_context(token)


def test_ambient_context_isolated_between_contexts():
    """Two copied Contexts (≈ two concurrent agents) don't leak into each other."""
    import contextvars

    def _in_conversation(cid):
        set_conversation_context(cid)
        return get_conversation_context()

    assert contextvars.copy_context().run(_in_conversation, "agent-a") == "agent-a"
    assert contextvars.copy_context().run(_in_conversation, "agent-b") == "agent-b"
    # The outer (test) context stays clean.
    assert get_conversation_context() is None


def test_ambient_context_propagates_via_thread_context_helper():
    """propagate_context_to_thread carries the conversation onto executor workers (MoA path)."""
    from concurrent.futures import ThreadPoolExecutor

    from tools.context import propagate_context_to_thread

    token = set_conversation_context("moa-root")
    try:
        with ThreadPoolExecutor(max_workers=1) as ex:
            plain = ex.submit(get_conversation_context).result()
            propagated = ex.submit(propagate_context_to_thread(get_conversation_context)).result()
    finally:
        reset_conversation_context(token)

    # Bare submit loses the ContextVar; the propagation wrapper keeps it.
    assert plain is None
    assert propagated == "moa-root"


def test_sticky_key_resolves_to_the_ambient_conversation():
    """The load-bearing case is the auxiliary call sites (compression, titles, vision, MoA slots):
    they pass no ``session_id`` at all and must still route with their conversation.

    The explicit-argument case matters for installs that opt out of the default
    ``compression.in_place: true`` (#38763) and therefore still rotate ``agent.session_id`` at
    compaction, and for delegate-subagent trees that route as the parent conversation.
    """
    from providers import get_provider_profile

    profile = get_provider_profile("openrouter")
    token = set_conversation_context("root-conversation")
    try:
        # Rotated segment id passed explicitly: the root still wins.
        assert profile.build_extra_body(session_id="segment-after-compaction")["session_id"] == "root-conversation"
        # Auxiliary call sites pass no session_id but inherit the context.
        assert profile.build_extra_body()["session_id"] == "root-conversation"
    finally:
        reset_conversation_context(token)


def test_compress_context_preserves_ambient_context(monkeypatch):
    """In-turn compaction inherits the turn's root and restores it untouched."""
    import agent.conversation_compression as cc
    from run_agent import AIAgent

    seen = {}

    def _fake_compress(agent, messages, system_message, **kwargs):
        seen["conversation"] = get_conversation_context()
        return ([], "")

    monkeypatch.setattr(cc, "compress_context", _fake_compress)

    class _Agent:
        def _conversation_root_id(self):
            # A rotated segment id must never win over the ambient root.
            return "segment-after-compaction"

    token = set_conversation_context("outer-root")
    try:
        AIAgent._compress_context(_Agent(), [], "sys")
        assert seen["conversation"] == "outer-root"
        assert get_conversation_context() == "outer-root"
    finally:
        reset_conversation_context(token)
