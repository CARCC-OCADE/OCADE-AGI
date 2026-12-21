"""The Webapp's gateway socket answers for the profile its ticket names, on a multiplexed gateway.

A browser tab's ``/api/ws`` reaches the gateway through the dashboard mount (``chat_ws.gateway_ws``),
not the native ticket path (``gateway/run_api.py``) that wraps the socket in ``owner_scope``. A
profile ticket whose profile has no authority bound must be refused, never served as the launch
profile.

Real ``gateway_ws``, ``handle_ws`` and session authorities; only the upgrade gate (which stamps the
ticket's identity and home on the socket) and HTTP are substituted.
"""

import asyncio
import io
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from starlette.websockets import WebSocketDisconnect

from tests.gateway.fixtures.storage_handles import storage_handle


def _home(home):
    home.mkdir(parents=True, exist_ok=True)
    (home / "config.yaml").write_text("model:\n  provider: openrouter\n  default: fixture-model\n")


@pytest.fixture
def gateway(tmp_path, monkeypatch):
    """A multiplexed runner serving the launch home and profile ``b``, each with its own authority."""
    from agent import secret_scope
    from gateway.config import GatewayConfig
    from gateway.session import SessionStore
    from gateway.session_authority import SessionAuthority
    from tui_gateway import launch_profile_policy, server

    launch, b = tmp_path / "launch", tmp_path / "launch" / "profiles" / "b"
    _home(launch)
    _home(b)
    monkeypatch.setenv("OCADE_HOME", str(launch))
    monkeypatch.setenv("OCADE_SHARED_AUTH_DIR", str(tmp_path / "shared-auth"))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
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

    http_hits = []

    def http_edge(request):
        http_hits.append(request.url.host)
        return httpx.Response(200, json={})

    real_client = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda *a, **k: real_client(*a, **{**k, "transport": httpx.MockTransport(http_edge)}))

    def urlopen(request, *args, **kwargs):
        http_hits.append(httpx.URL(request.full_url).host)
        response = io.BytesIO(json.dumps({"ok": True}).encode())
        response.status = 200
        return response
    monkeypatch.setattr("urllib.request.urlopen", urlopen)

    from ocade_cli import mcp_startup
    from ocade_cli.web_routers import chat_ws

    async def allowed(*_a, **_k):
        return True
    monkeypatch.setattr(chat_ws, "_close_unless_sidecar_allowed", allowed)
    monkeypatch.setattr(mcp_startup, "start_deferred_mcp_discovery_now", lambda: None)
    try:
        yield SimpleNamespace(launch=launch, b=b, authority=runner.session_authority, http_hits=http_hits)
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


def test_a_profile_ticket_with_no_authority_bound_is_refused_not_served_as_the_launch_profile(gateway):
    from ocade_cli.web_routers import chat_ws
    ws = _Socket(None, [{"jsonrpc": "2.0", "id": "cfg", "method": "config.get", "params": {}}], gateway.b)

    asyncio.run(chat_ws.gateway_ws(ws))

    assert ws.closed == 1013
    assert ws.sent == [] and gateway.http_hits == []
