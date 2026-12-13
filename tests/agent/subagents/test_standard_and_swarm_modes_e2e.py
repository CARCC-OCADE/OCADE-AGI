"""Standard (single agent) and swarm (parallel fan-out) turns run end-to-end on the real engine.

A real ``AIAgent`` runs a turn against the scripted loopback provider (``FakeLLMServer``). The parent
model answers from a script; every child is a real ``AIAgent`` built by ``delegate_task``, talks to the
same provider, and is identified by the ``CHILD-<name>`` marker that opens its first user message.

The session is a finite one-shot (``OCADE_SINGLE_QUERY_SESSION=1``, the ``ocade chat -q`` surface): its
delegations join inside the tool call, so nothing is left running after the turn returns and the
contracts can be read from ``run_conversation``'s own message list.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

import pytest

from tests.e2e.core.history._helpers import NO_BACKGROUND_REVIEW, OFFLINE_CONFIG
from tests.fakes.fake_llm_provider import Error, FakeLLMServer, Text, ToolCall, write_ocade_home

PARENT_GOAL = "PARENT-GOAL coordinate the task"
PARENT_FINAL = "parent final answer"
# Bound on every wait inside a scripted responder: a regression that serialises children must fail an
# assertion, never hang the suite.
WAIT_BOUND = 15.0
FAILURE_STATUSES = {"error", "failed"}


def _first_user_text(record: dict) -> str:
    messages = record["body"].get("messages", [])
    return str(next((m.get("content") for m in messages if m.get("role") == "user"), ""))


def _is_main(record: dict) -> bool:
    """Main-turn requests carry ``tools``; auxiliary calls (titles, summaries) do not."""
    return "tools" in record["body"]


def _last_role(record: dict) -> str | None:
    messages = record["body"].get("messages") or []
    return messages[-1].get("role") if messages else None


def _child_name(record: dict) -> str | None:
    """The ``CHILD-<name>`` marker a child's first user message opens with, or None for the parent."""
    first = _first_user_text(record)
    return first.split()[0] if first.startswith("CHILD-") else None


def _delegate_results(messages: list[dict]) -> list[dict]:
    """Parsed JSON of every tool message in a conversation, in order."""
    return [json.loads(m.get("content") or "{}") for m in messages if m.get("role") == "tool"]


def _build_agent(base_url: str, *, max_concurrent: int = 10, oneshot_max: int = 0):
    from persistence_assembly import open_persistence, profile_scope
    from run_agent import AIAgent

    delegation = (
        "delegation:\n"
        f"  max_concurrent_children: {max_concurrent}\n"
        f"  oneshot_max_children: {oneshot_max}\n"
    )
    write_ocade_home(
        Path(os.environ["OCADE_HOME"]), base_url,
        extra_config=OFFLINE_CONFIG + NO_BACKGROUND_REVIEW + delegation,
    )
    return AIAgent(
        provider="custom",
        base_url=base_url,
        api_key="sk-fake-e2e",
        model="fake-model",
        max_iterations=20,
        persistence=open_persistence(profile_scope()),
        session_id="standard-swarm-e2e",
        quiet_mode=True,
        platform="cli",
    )


@pytest.fixture(autouse=True)
def _oneshot_session(monkeypatch):
    monkeypatch.setenv("OCADE_SINGLE_QUERY_SESSION", "1")


def _parent_delegates(tasks: list[dict]):
    """Parent script: one delegate_task call with ``tasks``, then the final answer once its result is back."""

    def parent(record):
        if _last_role(record) == "tool":
            return Text(PARENT_FINAL)
        return ToolCall("delegate_task", {"tasks": tasks})

    return parent


def test_standard_single_task_returns_child_summary_to_parent():
    def respond(record):
        if not _is_main(record):
            return Text("aux")
        name = _child_name(record)
        if name:
            return Text(f"{name} report")
        return _parent_delegates([{"goal": "CHILD-ONLY audit the module"}])(record)

    with FakeLLMServer(respond) as srv:
        result = _build_agent(srv.base_url).run_conversation(PARENT_GOAL)

    assert result.get("final_response") == PARENT_FINAL
    (batch,) = _delegate_results(result["messages"])
    (entry,) = batch["results"]
    assert entry["status"] == "completed"
    assert entry["summary"] == "CHILD-ONLY report"
    assert entry["task_index"] == 0


def test_swarm_children_run_concurrently_and_results_return_in_task_order():
    names = ["CHILD-A", "CHILD-B", "CHILD-C"]
    # Every child must be in flight at once: a serialised batch breaks the barrier and fails the child.
    arrived = threading.Barrier(len(names), timeout=WAIT_BOUND)

    def respond(record):
        if not _is_main(record):
            return Text("aux")
        name = _child_name(record)
        if name:
            arrived.wait()
            return Text(f"{name} done")
        return _parent_delegates([{"goal": f"{n} work"} for n in names])(record)

    with FakeLLMServer(respond) as srv:
        result = _build_agent(srv.base_url).run_conversation(PARENT_GOAL)

    (batch,) = _delegate_results(result["messages"])
    assert [e["task_index"] for e in batch["results"]] == [0, 1, 2]
    assert [e["status"] for e in batch["results"]] == ["completed"] * 3
    assert [e["summary"] for e in batch["results"]] == [f"{n} done" for n in names]
    assert result.get("final_response") == PARENT_FINAL


def test_oversized_batch_is_refused_before_any_child_starts():
    child_requests: list[str] = []

    def respond(record):
        if not _is_main(record):
            return Text("aux")
        name = _child_name(record)
        if name:
            child_requests.append(name)
            return Text("must not run")
        return _parent_delegates([{"goal": f"CHILD-{i} work"} for i in range(3)])(record)

    with FakeLLMServer(respond) as srv:
        result = _build_agent(srv.base_url, max_concurrent=2).run_conversation(PARENT_GOAL)

    (refusal,) = _delegate_results(result["messages"])
    assert "Too many tasks" in refusal.get("error", "")
    assert "max_concurrent_children is 2" in refusal["error"]
    assert child_requests == []


def test_one_shot_budget_refuses_an_oversized_call_and_says_what_remains():
    child_requests: list[str] = []

    def respond(record):
        if not _is_main(record):
            return Text("aux")
        name = _child_name(record)
        if name:
            child_requests.append(name)
            return Text("must not run")
        return _parent_delegates([{"goal": f"CHILD-{i} work"} for i in range(3)])(record)

    with FakeLLMServer(respond) as srv:
        result = _build_agent(srv.base_url, oneshot_max=2).run_conversation(PARENT_GOAL)

    (refusal,) = _delegate_results(result["messages"])
    assert "asks for 3 subagent(s)" in refusal["error"]
    assert "2 of 2 remain" in refusal["error"]
    assert child_requests == []


def test_failing_child_is_isolated_from_its_siblings():
    def respond(record):
        if not _is_main(record):
            return Text("aux")
        name = _child_name(record)
        if name == "CHILD-BAD":
            return Error(status=500, message="scripted child failure")
        if name:
            return Text(f"{name} clean")
        return _parent_delegates([{"goal": "CHILD-BAD break"}, {"goal": "CHILD-GOOD check"}])(record)

    with FakeLLMServer(respond) as srv:
        result = _build_agent(srv.base_url).run_conversation(PARENT_GOAL)

    (batch,) = _delegate_results(result["messages"])
    bad, good = batch["results"]
    assert bad["status"] in FAILURE_STATUSES
    assert good["status"] == "completed"
    assert good["summary"] == "CHILD-GOOD clean"
    assert result.get("final_response") == PARENT_FINAL


@pytest.mark.parametrize("names", [["CHILD-A"], ["CHILD-A", "CHILD-B"]], ids=["standard-single-child", "swarm-fan-out"])
def test_parent_interrupt_stops_wedged_children_and_returns_promptly(names):
    all_started = threading.Event()
    arrived: list[str] = []
    arrived_lock = threading.Lock()
    release = threading.Event()

    def respond(record):
        if not _is_main(record):
            return Text("aux")
        name = _child_name(record)
        if name:
            with arrived_lock:
                arrived.append(name)
                if len(arrived) == len(names):
                    all_started.set()
            release.wait(timeout=WAIT_BOUND)  # every child parked in a model call until the test releases it
            return Text(f"{name} late")
        return _parent_delegates([{"goal": f"{n} stall"} for n in names])(record)

    outcome: dict = {}
    with FakeLLMServer(respond) as srv:
        agent = _build_agent(srv.base_url)
        worker = threading.Thread(
            target=lambda: outcome.update(result=agent.run_conversation(PARENT_GOAL)), daemon=True,
        )
        try:
            worker.start()
            assert all_started.wait(WAIT_BOUND), "not every child reached the provider"
            children = list(agent._active_children)
            assert len(children) == len(names)
            agent.interrupt("stop the swarm")
            # interrupt() fans out to the live children synchronously: each child gets the stop itself, not only
            # the parent's wait on it.
            assert all(child._interrupt_requested is True for child in children)
            worker.join(timeout=WAIT_BOUND)
            assert not worker.is_alive(), "parent turn stayed blocked on wedged children after interrupt"
        finally:
            release.set()
            worker.join(timeout=WAIT_BOUND)

    (batch,) = _delegate_results(outcome["result"]["messages"])
    assert [e["status"] for e in batch["results"]] == ["interrupted"] * len(names)
