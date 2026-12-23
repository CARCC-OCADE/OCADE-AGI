"""The Webapp's gateway socket answers for the profile its ticket names, on a multiplexed gateway.

A browser tab's ``/api/ws`` reaches the gateway through the dashboard mount (``chat_ws.gateway_ws``),
not the native ticket path (``gateway/run_api.py``) that wraps the socket in ``owner_scope``. The
authority answers ``-32601`` for a method only the legacy dispatcher has, so the frame falls back to
the legacy handler, which reads its profile's secrets through the socket's scope: unbound, a
multiplexed gateway refused the read (``UnscopedSecretError`` -> "no profile secret scope on a
multiplexed call"). ``dispatch_legacy`` binds a non-launch ticket's profile; a launch-profile socket
relies on ``gateway_ws``'s own scope.

Real ``gateway_ws``, ``handle_ws``, session authorities and legacy fallback; only the upgrade gate
(which stamps the ticket's identity and home on the socket) is substituted, and the legacy method is a
probe that reports the home and secret it reads.
"""

import asyncio
import json
import logging
from pathlib import Path
from types import SimpleNamespace

import pytest
from starlette.websockets import WebSocketDisconnect

from tests.gateway.fixtures.storage_handles import close_storage_handles, storage_handle


PROBE = "scope.probe"


def _home(home, label):
    home.mkdir(parents=True, exist_ok=True)
    (home / "config.yaml").write_text("model:\n  provider: openrouter\n  default: fixture-model\n")
    (home / ".env").write_text(f"OPENROUTER_API_KEY=sk-or-{label}\n")


@pytest.fixture
def gateway(tmp_path, monkeypatch):
    """A multiplexed runner serving the launch home and profile ``b``, each with its own authority."""
    from agent import secret_scope
    from gateway.config import GatewayConfig
    from gateway.session import SessionStore
    from gateway.session_authority import SessionAuthority
    from tui_gateway import launch_profile_policy, server

    launch, b = tmp_path / "launch", tmp_path / "launch" / "profiles" / "b"
    _home(launch, "launch")
    _home(b, "b")
    monkeypatch.setenv("OCADE_HOME", str(launch))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setattr(launch_profile_policy, "_snapshot", None)
    monkeypatch.setattr(server, "_ocade_home", str(launch))
    monkeypatch.setattr(server, "_served_profile_homes", set())
    previous = secret_scope.is_multiplex_active()
    launch_profile_policy.activate_multi_profile_hosting()

    by_home = {}
    runner = SimpleNamespace(_draining=False, config=SimpleNamespace(multiplex_profiles=True))
    runner.session_authorities = SimpleNamespace(for_home=lambda home: by_home.get(Path(home).resolve()))
    for home in (launch, b):
        db = storage_handle(home)
        runner.session_store = SessionStore(config=GatewayConfig(), sessions_dir=home / "sessions")
        by_home[home.resolve()] = SessionAuthority(runner, profile_id=str(home), instance_id="first",
                                                   persistence=db, epoch=db.runtime.begin_epoch(instance_id="first"))
    runner.session_authority = by_home[launch.resolve()]

    def probe(rid, params):
        from ocade_constants import get_ocade_home
        return {"jsonrpc": "2.0", "id": rid, "result": {
            "home": str(get_ocade_home()), "key": secret_scope.get_secret("OPENROUTER_API_KEY")}}
    monkeypatch.setitem(server._methods, PROBE, probe)

    from ocade_cli import mcp_startup
    from ocade_cli.web_routers import chat_ws

    async def allowed(*_a, **_k):
        return True
    monkeypatch.setattr(chat_ws, "_close_unless_sidecar_allowed", allowed)
    monkeypatch.setattr(mcp_startup, "start_deferred_mcp_discovery_now", lambda: None)
    try:
        yield SimpleNamespace(launch=launch, b=b, authority=runner.session_authority)
    finally:
        secret_scope.set_multiplex_active(previous)


class _Socket:
    """An accepted ``/api/ws`` connection carrying what the upgrade gate stamps on a Webapp ticket."""

    def __init__(self, authority, frames, ticket_home=None):
        self.app = SimpleNamespace(state=SimpleNamespace(session_authority=authority))
        self.scope, self.client, self.closed, self.sent = {}, None, None, []
        self._ocade_auth_identity = {"user_id": "owner", "provider": "session-token"}
        self._ocade_ticket_profile_home = None if ticket_home is None else str(ticket_home)
        self._frames = [json.dumps(frame) for frame in frames]
        self._answered = asyncio.Event()

    async def accept(self, subprotocol=None):
        pass

    async def close(self, code=None):
        self.closed = code

    async def send_text(self, text):
        frame = json.loads(text)
        self.sent.append(frame)
        if frame.get("id") is not None:
            self._answered.set()

    async def receive_text(self):
        if self._frames:
            return self._frames.pop(0)
        await asyncio.wait_for(self._answered.wait(), 20)
        raise WebSocketDisconnect(1000)

    def reply(self, req_id):
        return next(frame for frame in self.sent if frame.get("id") == req_id)


def _probe_over_socket(gateway, ticket_home):
    from ocade_cli.web_routers import chat_ws
    ws = _Socket(gateway.authority, [{"jsonrpc": "2.0", "id": "probe", "method": PROBE, "params": {}}], ticket_home)
    asyncio.run(chat_ws.gateway_ws(ws))
    assert ws.closed is None, ws.closed
    return ws.reply("probe")


def test_a_legacy_method_on_a_webapp_socket_reads_its_tickets_profile(gateway, caplog):
    with caplog.at_level(logging.WARNING):
        seen = [_probe_over_socket(gateway, home) for home in (gateway.b, gateway.launch, gateway.b)]

    for reply, home, label in zip(seen, (gateway.b, gateway.launch, gateway.b), ("b", "launch", "b")):
        assert reply.get("result") == {"home": str(home), "key": f"sk-or-{label}"}, reply
    assert "no profile secret scope" not in caplog.text


def test_a_profile_ticket_with_no_authority_bound_is_refused_not_served_as_the_launch_profile(gateway):
    from ocade_cli.web_routers import chat_ws
    ws = _Socket(None, [{"jsonrpc": "2.0", "id": "probe", "method": PROBE, "params": {}}], gateway.b)

    asyncio.run(chat_ws.gateway_ws(ws))

    assert ws.closed == 1013
    assert ws.sent == []
