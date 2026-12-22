"""Each web capability picks its own route: the user's own key or the tool gateway.

A stored ``extract_backend: gateway`` must send extract through the gateway while search keeps the
user's own Firecrawl key, and picking a row for search must leave that extract route alone (#100513).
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


def test_web_capabilities_choose_own_key_or_gateway(client, monkeypatch):
    import plugins.web.firecrawl.provider as fc
    import tools.web_tools as wt
    from ocade_cli.config import load_config, save_config

    monkeypatch.setenv("FIRECRAWL_API_KEY", "fc-own-key")
    monkeypatch.setattr(fc._gateway, "resolve_managed_tool_gateway", lambda *a, **k: types.SimpleNamespace(
        user_token="gateway-tok", gateway_origin="https://firecrawl-gateway.example"))
    monkeypatch.setattr(fc, "Firecrawl", lambda **kw: types.SimpleNamespace(kwargs=kw), raising=False)
    monkeypatch.setattr(wt, "_firecrawl_client", None, raising=False)

    config = load_config()
    config.setdefault("web", {})["extract_backend"] = "gateway"
    save_config(config)
    body = {"provider": "Firecrawl", "capability": "search"}
    assert client.put("/api/tools/toolsets/web/provider", json=body).status_code == 200

    web = load_config()["web"]
    assert (web["search_backend"], web["extract_backend"]) == ("firecrawl", "gateway")
    assert fc._get_firecrawl_client("search").kwargs["api_key"] == "fc-own-key"
    assert fc._get_firecrawl_client("extract").kwargs["api_key"] == "gateway-tok"
