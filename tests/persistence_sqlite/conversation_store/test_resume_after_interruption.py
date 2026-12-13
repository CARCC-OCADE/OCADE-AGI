"""Session resume after an abrupt stop: the committed transcript is what the next process reads.

A CLI or gateway process can die between two transcript writes (a kill during a tool call,
a crash before the tool result lands). The store commits each append on its own, so the rows
that were written before the stop must reload in insertion order, the half-finished tool call
must not be replayed to the model as a pending request, and the transcript the user sees must
keep every row that was actually written. These tests use a real SQLite file and a second
``StoreHolder`` opened on it while the first writer is left unclosed, which is what a
restarted process sees after the stop.
"""

from __future__ import annotations

import pytest

from persistence.sqlite._holder import StoreHolder
from persistence.sqlite.conversation._store.messages import (
    append_message,
    get_messages,
    get_resume_conversations,
)
from persistence.sqlite.conversation._store.sessions import create_session

SESSION = "resume-interrupted"


def _tool_call(call_id: str) -> list[dict]:
    return [{"id": call_id, "type": "function", "function": {"name": "terminal", "arguments": "{}"}}]


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "state.db"


@pytest.fixture
def interrupted(db_path):
    """A transcript whose last tool call never got its result: the process stopped mid-tool.

    The first holder is deliberately not closed, so the file is reopened the way a restarted
    process would find it.
    """
    writer = StoreHolder(db_path=db_path)
    create_session(writer, SESSION, "cli")
    append_message(writer, SESSION, "user", content="first ask")
    append_message(writer, SESSION, "assistant", content=None, tool_calls=_tool_call("call_1"))
    append_message(writer, SESSION, "tool", content="ok", tool_name="terminal", tool_call_id="call_1")
    append_message(writer, SESSION, "user", content="second ask")
    append_message(writer, SESSION, "assistant", content=None, tool_calls=_tool_call("call_2"))
    return writer


def test_committed_rows_reload_in_order_after_abrupt_stop(interrupted, db_path):
    resumed = StoreHolder(db_path=db_path)

    rows = get_messages(resumed, SESSION)
    assert [r["role"] for r in rows] == ["user", "assistant", "tool", "user", "assistant"]
    assert [r["id"] for r in rows] == sorted(r["id"] for r in rows)

    _model, display = get_resume_conversations(resumed, SESSION)
    assert [m["content"] for m in display if m["role"] == "user"] == ["first ask", "second ask"]
    assert len(display) == len(rows), "the transcript shown on resume keeps every committed row"


def test_half_finished_tool_call_is_not_replayed_to_the_model(interrupted, db_path):
    resumed = StoreHolder(db_path=db_path)

    model, _display = get_resume_conversations(resumed, SESSION)

    # Every tool call the model is shown has its result in the same history; the dangling
    # request from the interrupted turn (call_2) is dropped instead of making the next request
    # fail on an unanswered tool call.
    answered = {m.get("tool_call_id") for m in model if m["role"] == "tool"}
    requested = {tc["id"] for m in model if m["role"] == "assistant" for tc in (m.get("tool_calls") or [])}
    assert requested <= answered
    assert "call_2" not in requested
    assert "call_1" in requested


def test_resumed_session_takes_the_next_turn_without_duplicating_history(interrupted, db_path):
    resumed = StoreHolder(db_path=db_path)
    before = len(get_messages(resumed, SESSION))

    append_message(resumed, SESSION, "user", content="third ask after resume")
    append_message(resumed, SESSION, "assistant", content="answer")

    reopened = StoreHolder(db_path=db_path)
    rows = get_messages(reopened, SESSION)
    assert len(rows) == before + 2
    assert [r["content"] for r in rows[-2:]] == ["third ask after resume", "answer"]
    model, _display = get_resume_conversations(reopened, SESSION)
    assert model[-1]["content"] == "answer"
