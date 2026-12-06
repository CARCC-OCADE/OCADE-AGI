"""The legacy single-query runner honours argv (#54648).

The main console script now selects the full CLI. The legacy parser remains
available through run_agent.py and must keep forwarding single-query options.
"""

from __future__ import annotations

import sys

import pytest

import run_agent


def _run_console_script(monkeypatch, *argv: str):
    from agent.legacy_cli import main

    monkeypatch.setattr(sys, "argv", ["ocade", *argv])
    try:
        return main()
    except SystemExit as exc:
        return exc.code


@pytest.mark.parametrize("argv", [("--help",), ("-h",), ("--version",), ()])
def test_metadata_invocations_never_start_an_agent(argv, monkeypatch, capsys):
    def _no_agent(**_kwargs):
        raise AssertionError("a metadata invocation built an agent")

    monkeypatch.setattr(run_agent, "AIAgent", _no_agent)

    assert _run_console_script(monkeypatch, *argv) in (0, None)
    out = capsys.readouterr().out
    assert "usage: ocade" in out or out.startswith("OCADE v")


def test_query_and_runner_options_reach_the_agent(monkeypatch, capsys):
    seen = {}

    class _Agent:
        def __init__(self, **kwargs):
            seen["init"] = kwargs

        def run_conversation(self, query):
            seen["query"] = query
            return {"completed": True, "api_calls": 1, "messages": [], "final_response": "ok"}

    monkeypatch.setattr(run_agent, "AIAgent", _Agent)

    assert _run_console_script(monkeypatch, "--query", "hello there", "--max-turns", "3",
                               "--disabled-toolsets", "web") in (0, None)
    assert seen["query"] == "hello there"
    assert seen["init"]["max_iterations"] == 3
    assert seen["init"]["disabled_toolsets"] == ["web"]
