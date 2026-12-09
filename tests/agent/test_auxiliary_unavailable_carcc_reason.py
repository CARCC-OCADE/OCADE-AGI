"""The goal judge names a CARCC auxiliary auth failure instead of an opaque judge error (#42177).

``_resolve_carcc_runtime_api`` swallows the CARCC resolver's ``AuthError`` so the ladder can fall
back; the failure must still reach the operator (one WARNING) and the goal-loop status line.
"""
import logging

import pytest

import ocade_yaml as yaml

import agent.auxiliary_unavailable as unavailable
from ocade_cli.auth_constants import AuthError


def _reset(monkeypatch):
    monkeypatch.setattr(unavailable, "_last_carcc_detail", None)
    monkeypatch.setattr(unavailable, "_logged_carcc_details", set())


def test_goal_judge_reason_names_carcc_auth_failure_and_still_fails_open(tmp_path, monkeypatch):
    """Real judge_goal → call_llm → ladder with goal_judge pinned to carcc and no CARCC login."""
    _reset(monkeypatch)
    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    (tmp_path / "config.yaml").write_text(yaml.safe_dump({
        "model": {"provider": "carcc", "default": "test-model"},
        "auxiliary": {"goal_judge": {"provider": "carcc", "model": "test-model"}},
    }), encoding="utf-8")
    from ocade_cli.goals import judge_goal

    verdict, reason, parse_failed, wait_directive, judge_errored = judge_goal(
        "ship the fix", "edited the file and ran the tests", timeout=5)

    assert (verdict, parse_failed, wait_directive, judge_errored) == ("continue", False, None, True)
    assert reason.startswith("goal_judge auxiliary client unavailable: CARCC Portal runtime credentials unavailable:")
    assert "ocade model" in reason, reason
    assert "judge error" not in reason


def test_carcc_credential_failure_is_remembered_and_warned_once(caplog, monkeypatch):
    _reset(monkeypatch)
    exc = AuthError("Invalid refresh token", provider="carcc", code="invalid_grant", relogin_required=True)
    with caplog.at_level(logging.WARNING, logger="agent.auxiliary_unavailable"):
        detail = unavailable.record_carcc_credential_failure(exc)
        unavailable.record_carcc_credential_failure(exc)

    assert detail.startswith("CARCC Portal runtime credentials unavailable: ")
    assert "invalid_grant" in detail and "ocade model" in detail
    assert unavailable.carcc_credential_failure_detail() == detail
    assert sum(detail in rec.getMessage() for rec in caplog.records) == 1
    unavailable.clear_carcc_credential_failure()
    assert unavailable.carcc_credential_failure_detail() is None


def test_never_logged_in_is_debug_but_a_dead_credential_warns(caplog, monkeypatch, tmp_path):
    """The auto-route walk resolves CARCC on every pass; users who never chose CARCC must not be nagged."""
    _reset(monkeypatch)
    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    not_logged_in = AuthError("Ocade is not logged into CARCC Portal.", provider="carcc", relogin_required=True)
    dead = AuthError("Invalid refresh token", provider="carcc", code="invalid_grant", relogin_required=True)
    with caplog.at_level(logging.DEBUG, logger="agent.auxiliary_unavailable"):
        quiet = unavailable.record_carcc_credential_failure(not_logged_in)
        loud = unavailable.record_carcc_credential_failure(dead)

    levels = {rec.levelno for rec in caplog.records if quiet in rec.getMessage()}
    assert levels == {logging.DEBUG}, caplog.records
    assert {rec.levelno for rec in caplog.records if loud in rec.getMessage()} == {logging.WARNING}
    assert "ocade model" in quiet  # the goal judge still gets the remediation text


def test_never_logged_in_carcc_resolve_logs_no_carcc_warning(caplog, monkeypatch, tmp_path):
    """resolve_provider_client("carcc", is_vision=True), the vision auto chain's CARCC step, with no login."""
    _reset(monkeypatch)
    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    from agent.auxiliary_client import resolve_provider_client

    with caplog.at_level(logging.DEBUG):
        assert resolve_provider_client("carcc", None, is_vision=True) == (None, None)

    assert "not logged into CARCC Portal" in (unavailable.carcc_credential_failure_detail() or "")
    warned = [rec.getMessage() for rec in caplog.records if rec.levelno >= logging.WARNING and "CARCC" in rec.getMessage()]
    assert warned == []


def _unreadable_auth_store(provider):
    raise OSError("auth.json unreadable")


@pytest.mark.parametrize("state_reader", [
    lambda provider: {"tokens": {"access_token": "stale"}},
    _unreadable_auth_store,
], ids=["stored-login", "unreadable-store"])
def test_dead_credential_with_missing_code_still_warns(caplog, monkeypatch, state_reader):
    """A ``carcc_auth_missing*`` code still warns when a login is stored, or the store can't be read."""
    _reset(monkeypatch)
    monkeypatch.setattr("ocade_cli.auth.get_provider_auth_state", state_reader)
    dead = AuthError("Session expired and no refresh token is available.", provider="carcc",
                     code="carcc_auth_missing_refresh_token", relogin_required=True)

    with caplog.at_level(logging.DEBUG, logger="agent.auxiliary_unavailable"):
        detail = unavailable.record_carcc_credential_failure(dead)

    levels = {rec.levelno for rec in caplog.records if detail in rec.getMessage()}
    assert levels == {logging.WARNING}, caplog.records


def test_debug_for_a_message_does_not_hide_a_later_warning(caplog, monkeypatch):
    _reset(monkeypatch)
    missing = AuthError("Ocade is not logged into CARCC Portal.", provider="carcc", code="carcc_auth_missing",
                        relogin_required=True)
    states = iter([{}, {"tokens": {"access_token": "stale"}}])
    monkeypatch.setattr("ocade_cli.auth.get_provider_auth_state", lambda provider: next(states))

    with caplog.at_level(logging.DEBUG, logger="agent.auxiliary_unavailable"):
        first = unavailable.record_carcc_credential_failure(missing)
        second = unavailable.record_carcc_credential_failure(missing)

    assert first == second
    assert [rec.levelno for rec in caplog.records if first in rec.getMessage()] == [logging.DEBUG, logging.WARNING]
