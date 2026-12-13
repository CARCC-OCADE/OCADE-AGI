"""Operator network and terminal actions stay behind the dashboard's real auth middleware."""

import httpx
import pytest

from ocade_cli import web_server
from ocade_cli.web_routers import config_env, files, profiles


@pytest.mark.asyncio
@pytest.mark.parametrize("action", ["custom_endpoint", "media", "profile_terminal"])
async def test_unauthenticated_operator_actions_never_reach_network_or_process_seams(monkeypatch, action):
    def forbidden(*args, **kwargs):
        pytest.fail("Unauthenticated request reached an operator-only side effect")

    monkeypatch.setattr(web_server.app.state, "bound_host", "127.0.0.1", raising=False)
    monkeypatch.setattr(web_server.app.state, "auth_required", False, raising=False)
    monkeypatch.setattr(config_env, "_endpoint_probe_client", forbidden)
    monkeypatch.setattr(files, "_media_proxy_get", forbidden)
    monkeypatch.setattr(profiles, "_profile_setup_command", forbidden)
    transport = httpx.ASGITransport(app=web_server.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as client:
        if action == "custom_endpoint":
            response = await client.post("/api/providers/custom-endpoints/validate", json={
                "name": "local", "base_url": "http://127.0.0.1:9001/v1", "model": "fixture",
            })
        elif action == "media":
            response = await client.get("/api/media/proxy", params={"url": "https://v3.fal.media/image.png"})
        else:
            response = await client.post("/api/profiles/default/open-terminal")
    assert response.status_code == 401
