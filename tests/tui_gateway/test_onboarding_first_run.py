"""``onboarding.state`` / ``onboarding.start`` on a first install: a start with a provider opens one chat
with the install already marked due, a start with nothing to run on opens no chat and leaves the next
launch still due, and only the desktop's local backend opens onboarding by itself."""

from __future__ import annotations

import threading
from pathlib import Path

import pytest

from session_rules.onboarding_flow import Facts
from ocade_cli import install_state
from tests.tui_gateway.local_desktop import as_local_desktop_backend
from tui_gateway import server


@pytest.fixture
def root(tmp_path, monkeypatch) -> Path:
    home = tmp_path / "ocade-root"
    home.mkdir()
    monkeypatch.setenv("OCADE_HOME", str(home))
    monkeypatch.setattr(server, "_ocade_home", str(home))
    monkeypatch.setattr(server, "_db", None)
    monkeypatch.setattr("agent.onboarding_facts.read_facts", lambda **kw: Facts(os="macos", arch="arm64"))
    monkeypatch.setitem(server._methods, "session.resume",
                        lambda rid, params: {"result": {"session_id": f"rt-{params['session_id']}"}})
    monkeypatch.setitem(server._methods, "prompt.submit", lambda rid, params: {"result": {"status": "streaming"}})
    return home


def _first_boot(monkeypatch) -> None:
    """The desktop's first boot latches the install as due before the user adds a provider."""
    from ocade_cli import setup_record

    as_local_desktop_backend(monkeypatch)
    setup_record.reset_for_tests()  # the bootstrap runs once per process
    setup_record.run_bootstrap(announce=False)


def _save_key(home: Path) -> None:
    (home / ".env").write_text("OPENROUTER_API_KEY=sk-or-test\n", encoding="utf-8")


def _call(method: str, params: dict | None = None) -> dict:
    return server.handle_request({"jsonrpc": "2.0", "id": 9, "method": method, "params": params or {}})


def test_a_relaunch_reopens_the_run_a_first_install_started(root, monkeypatch):
    _first_boot(monkeypatch)
    _save_key(root)

    state = _call("onboarding.state")["result"]
    assert (state["run"], state["eligible"], state["session_id"]) == (True, True, None)
    first = _call("onboarding.start")["result"]
    again = _call("onboarding.start")["result"]

    assert again["stored_session_id"] == first["stored_session_id"] == _call("onboarding.state")["result"]["session_id"]


def test_a_start_with_no_provider_opens_no_chat_and_the_install_stays_due(root, monkeypatch):
    """The start opens no chat with no model behind it, so the desktop lands on provider setup. The
    install stays due: once a provider is set, the next start runs onboarding on it."""
    _first_boot(monkeypatch)

    refused = _call("onboarding.start", {"fresh_launch": True})

    assert refused["error"]["code"] == 5080
    state = _call("onboarding.state")["result"]
    assert (state["run"], state["eligible"], state["session_id"]) == (True, False, None)
    _save_key(root)
    assert "result" in _call("onboarding.start", {"fresh_launch": True})


def test_only_the_local_desktop_backend_opens_onboarding_by_itself(root, monkeypatch):
    assert _call("onboarding.state")["result"]["eligible"] is False   # CLI / SSH / URL backend

    as_local_desktop_backend(monkeypatch)
    install_state.mark_machine_used()
    assert _call("onboarding.state")["result"] == {"run": False, "eligible": False, "session_id": None, "run_id": None}

    _save_key(root)  # a key saved later
    assert _call("onboarding.state")["result"]["eligible"] is True


def test_eligible_follows_the_default_profile_not_the_launch_profile(root, monkeypatch):
    from ocade_cli import profiles
    work = profiles.create_profile("work", no_alias=True)
    monkeypatch.setenv("OCADE_HOME", str(work))
    monkeypatch.setattr(server, "_ocade_home", str(work))
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    _save_key(root)
    as_local_desktop_backend(monkeypatch)
    install_state.mark_machine_used()

    assert _call("onboarding.state")["result"]["eligible"] is True


def test_the_dev_fresh_install_switch_treats_a_used_machine_as_new(root, monkeypatch):
    as_local_desktop_backend(monkeypatch)
    _save_key(root)
    install_state.mark_machine_used()

    assert _call("onboarding.state")["result"]["run"] is False
    assert _call("onboarding.state", {"assume_fresh": True})["result"]["run"] is True
    assert "result" in _call("onboarding.start", {"assume_fresh": True})


def test_the_due_answer_is_worked_out_at_boot_and_served_from_there(root, monkeypatch):
    from ocade_cli import auth

    _first_boot(monkeypatch)
    _save_key(root)
    real, callers = auth.resolve_provider, []
    monkeypatch.setattr(auth, "resolve_provider",
                        lambda *a, **kw: (callers.append(threading.current_thread().name), real(*a, **kw))[1])
    server.start_due_boot()

    answers = [_call("onboarding.state")["result"] for _ in range(3)]

    assert answers[0]["run"] is True and answers[0]["eligible"] is True and answers == [answers[0]] * 3
    assert callers and set(callers) == {"onboarding-due"}  # the requests themselves never walk the ladder


ELSEWHERE = {
    "key_removed": (lambda root, _managed: (root / ".env").write_text("", encoding="utf-8"), "eligible"),
    "managed_onboarding_off": (lambda _root, managed: (managed / "config.yaml").write_text(
        "onboarding:\n  run: false\n", encoding="utf-8"), "run"),
}


@pytest.mark.parametrize("change", list(ELSEWHERE))
def test_the_cached_due_answer_follows_the_env_file_and_the_managed_layer(root, monkeypatch, tmp_path, change):
    managed = tmp_path / "managed"
    managed.mkdir()
    monkeypatch.setenv("OCADE_MANAGED_DIR", str(managed))
    _first_boot(monkeypatch)
    _save_key(root)
    cached = _call("onboarding.state")["result"]
    assert (cached["run"], cached["eligible"]) == (True, True)
    write, moved = ELSEWHERE[change]

    write(root, managed)

    assert _call("onboarding.state")["result"][moved] is False
