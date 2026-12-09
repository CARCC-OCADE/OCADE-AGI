"""Each web capability picks its own route: the user's own key or the CARCC Tool Gateway.

"Use for Extract" on the CARCC Subscription row must send extract through the gateway while search
keeps the user's own Firecrawl key, and the toolset-level CARCC pick must take both back. Before the
fix the managed pick wrote "firecrawl", which reads as the BYOK key, so the gateway was unreachable
per capability (#100513).
"""

import types

import pytest


@pytest.fixture()
def client(monkeypatch, _isolate_ocade_home):
    starlette = pytest.importorskip("starlette.testclient")
    from ocade_cli.web_server import _SESSION_HEADER_NAME, _SESSION_TOKEN, app

    test_client = starlette.TestClient(app)
    test_client.headers[_SESSION_HEADER_NAME] = _SESSION_TOKEN
    return test_client


def test_web_capability_picks_choose_own_key_or_carcc_gateway(client, monkeypatch):
    import plugins.web.firecrawl.provider as fc
    import tools.web_tools as wt
    from ocade_cli.config import load_config

    monkeypatch.setenv("FIRECRAWL_API_KEY", "fc-own-key")
    monkeypatch.setattr(fc._gateway, "resolve_managed_tool_gateway", lambda *a, **k: types.SimpleNamespace(
        carcc_user_token="carcc-tok", gateway_origin="https://firecrawl-gateway.example"))
    monkeypatch.setattr(fc, "Firecrawl", lambda **kw: types.SimpleNamespace(kwargs=kw), raising=False)
    monkeypatch.setattr(wt, "_firecrawl_client", None, raising=False)

    def put(**body):
        assert client.put("/api/tools/toolsets/web/provider", json=body).status_code == 200
        return client.get("/api/tools/toolsets/web/config").json()

    put(provider="Firecrawl", capability="search")
    data = put(provider="CARCC Subscription", capability="extract")
    assert (data["search_via_carcc"], data["extract_via_carcc"]) == (False, True)
    assert fc._get_firecrawl_client("search").kwargs["api_key"] == "fc-own-key"
    assert fc._get_firecrawl_client("extract").kwargs["api_key"] == "carcc-tok"

    data = put(provider="CARCC Subscription")
    web = load_config()["web"]
    assert not web.get("search_backend") and not web.get("extract_backend")
    assert (data["search_via_carcc"], data["extract_via_carcc"]) == (True, True)
