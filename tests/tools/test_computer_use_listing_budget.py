"""list_apps is one bounded lookup: a hung or failed enumeration is reported as an incomplete listing, never as an
empty success, and it returns within its budget. Drives the real asyncio bridge and session; only the MCP peer is a
stand-in (a process that never answers, one that answers with an error, one that answers)."""

import asyncio
import json
import os
import sys
import time
import types

import pytest

from tools.computer_use import cua_backend, cua_backend_session, tool
from tools.computer_use.cua_backend_session import _AsyncBridge, _CuaDriverSession


class _HungMcp:
    """Never answers list_apps (Windows UIA enumeration hang). Records whether the pending request was cancelled."""

    def __init__(self):
        self.cancelled = False

    async def call_tool(self, name, args):
        try:
            await asyncio.Event().wait()  # never set: the reply never arrives
        except asyncio.CancelledError:
            self.cancelled = True
            raise


class _ErrorMcp:
    async def call_tool(self, name, args):
        return types.SimpleNamespace(content=[types.SimpleNamespace(type="text", text="driver refused")],
                                     isError=True, structuredContent=None)


class _OkMcp:
    async def call_tool(self, name, args):
        return types.SimpleNamespace(content=[], isError=False,
                                     structuredContent={"apps": [{"name": "Notes", "pid": 7}]})


@pytest.fixture
def make_backend():
    bridges = []

    def make(mcp):
        bridge = _AsyncBridge()
        bridge.start()
        bridges.append(bridge)
        session = _CuaDriverSession(bridge)
        session._session, session._started = mcp, True
        backend = cua_backend.CuaDriverBackend()
        backend._session, backend._session_id = session, "listing-budget-test"
        return backend

    yield make
    for bridge in bridges:
        bridge.stop()


def test_hung_listing_returns_incomplete_within_budget_and_cancels_the_request(make_backend):
    mcp = _HungMcp()
    backend = make_backend(mcp)

    started = time.monotonic()
    listing = backend.list_apps_bounded(budget_s=1.0)
    elapsed = time.monotonic() - started

    assert elapsed < 5.0, f"one listing took {elapsed:.1f}s against a 1s budget"
    assert listing["complete"] is False
    assert listing["reason"] == "timeout"
    assert listing["timed_out_after_s"] == 1.0
    assert listing["apps"] == []
    assert listing["hint"], "an incomplete listing must tell the model what to do instead"
    # The bridge gave up waiting: the abandoned MCP request is cancelled, not left pending on the loop.
    deadline = time.monotonic() + 2.0
    while not mcp.cancelled and time.monotonic() < deadline:
        time.sleep(0.01)
    assert mcp.cancelled


def test_driver_error_is_not_reported_as_an_empty_listing(make_backend):
    listing = make_backend(_ErrorMcp()).list_apps_bounded(budget_s=5.0)

    assert listing["complete"] is False
    assert listing["reason"] == "driver_error"
    assert listing["apps"] == []


def test_answered_listing_is_complete(make_backend):
    listing = make_backend(_OkMcp()).list_apps_bounded(budget_s=5.0)

    assert listing == {"apps": [{"name": "Notes", "pid": 7}], "complete": True,
                       "timed_out_after_s": None, "reason": None, "hint": None}


def test_suspect_session_is_not_recreated_inside_a_listing(make_backend, monkeypatch):
    backend = make_backend(_OkMcp())
    backend._session._timeout_suspect = True

    def recreate_must_not_run(*_args, **_kwargs):
        raise AssertionError("a listing must not pay the 30s session recreate")

    monkeypatch.setattr(backend._session, "_recreate_session", recreate_must_not_run)

    listing = backend.list_apps_bounded(budget_s=5.0)

    assert listing["complete"] is False
    assert listing["reason"] == "session_suspect"


def test_listing_action_reports_the_same_shape_as_the_backend(make_backend):
    backend = make_backend(_HungMcp())

    class _Budgeted:
        def list_apps_bounded(self):
            return backend.list_apps_bounded(budget_s=1.0)

    payload = json.loads(tool._dispatch(_Budgeted(), "list_apps", {}))

    assert payload["complete"] is False
    assert payload["count"] == 0


def test_cli_fallback_stops_retrying_once_its_budget_is_spent():
    cmd = [sys.executable, "-c", "print('no json here')"]

    started = time.monotonic()
    with pytest.raises(RuntimeError, match="returned no JSON"):
        cua_backend_session._cli_run_json(cmd, dict(os.environ), "list_apps", timeout=1.0)

    # Four attempts with doubling backoff used to take about 3.5s past a 1s budget.
    assert time.monotonic() - started < 2.5


@pytest.mark.platforms("windows")
def test_live_windows_list_apps_answers_within_its_budget():
    """Live cua-driver on Windows, where a 99s listing was seen in an earlier run. Runs only on a Windows host; on any
    other host it is reported SKIPPED, never passed. Not verified in the Linux container this suite was written in."""
    from tools.computer_use import tool as live_tool

    started = time.monotonic()
    payload = json.loads(live_tool.handle_computer_use({"action": "list_apps"}, session_id="live-listing-budget"))
    elapsed = time.monotonic() - started

    assert elapsed < 30.0, f"list_apps took {elapsed:.1f}s; the listing budget should bound it"
    assert "complete" in payload
    if payload["complete"] is False:
        assert payload["reason"] in {"timeout", "driver_error", "session_suspect"}
        assert payload["hint"]
