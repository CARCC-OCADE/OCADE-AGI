"""Real config, dispatch and local HTTP must preserve web billing boundaries."""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import pytest
import httpx


@pytest.fixture
def local_gateway(monkeypatch):
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            requests.append((self.path, dict(self.headers), body))
            if self.path == "/v2/search":
                status = 200
                payload = {"success": True, "data": {"web": [{
                    "title": "Local fixture", "url": "https://example.test", "description": "fixture",
                }]}}
            else:
                status, payload = 503, {"error": "local test outage"}
            content = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def log_message(self, format, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setenv("TOOL_GATEWAY_USER_TOKEN", "test-gateway-token")
    monkeypatch.setenv("PERPLEXITY_GATEWAY_URL", base + "/perplexity")
    monkeypatch.setenv("FIRECRAWL_GATEWAY_URL", base)
    monkeypatch.setenv("PERPLEXITY_BASE_URL", base + "/direct")

    # CI omits the firecrawl extra; stand in for the SDK, still over real HTTP.
    class FirecrawlSDK:
        def __init__(self, api_key, api_url):
            self.api_key, self.api_url = api_key, api_url

        def search(self, query, limit):
            response = httpx.post(
                f"{self.api_url}/v2/search", json={"query": query, "limit": limit},
                headers={"Authorization": f"Bearer {self.api_key}"},
            )
            return response.json()

    monkeypatch.setattr("plugins.web.firecrawl.provider.Firecrawl", FirecrawlSDK)
    monkeypatch.setattr("tools.web_tools._firecrawl_client", None, raising=False)
    try:
        yield requests
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


@pytest.mark.parametrize(
    "selection,direct_key,expected_paths",
    [
        ({"backend": "gateway"}, False, ["/perplexity/search", "/v2/search"]),
        ({"backend": "gateway"}, True, ["/direct/search"]),
        ({"backend": "gateway", "search_backend": "perplexity"}, True, ["/direct/search"]),
        ({"search_backend": "perplexity"}, False, []),
        ({"backend": "gateway", "search_backend": "perplexity"}, False, []),
        ({"backend": "perplexity"}, False, []),
        ({"backend": "firecrawl", "search_backend": "perplexity"}, False, []),
        ({}, False, ["/perplexity/search", "/v2/search"]),
        ({"extract_backend": "exa"}, False, ["/perplexity/search", "/v2/search"]),
    ],
)
def test_only_managed_search_may_use_billed_fallback(
    monkeypatch, tmp_path, local_gateway, selection, direct_key, expected_paths,
):
    from ocade_cli.config import atomic_config_write
    from tools import web_tools
    from tests.tools.conftest import register_all_web_providers

    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    atomic_config_write(tmp_path / "config.yaml", {
        "web": {**selection, "keyless_rescue": False, "cache_enabled": True},
    })
    if direct_key:
        monkeypatch.setenv("PERPLEXITY_API_KEY", "test-direct-key")
    else:
        monkeypatch.delenv("PERPLEXITY_API_KEY", raising=False)
    register_all_web_providers()
    expected = [
        (path, "Bearer test-direct-key" if path == "/direct/search" else "Bearer test-gateway-token")
        for path in expected_paths
    ]
    for attempt in (1, 2):
        result = json.loads(web_tools.web_search_tool("local fixture", limit=3))
        # A fallback must not be cached: the identical query retries Perplexity.
        assert [(path, headers["Authorization"]) for path, headers, _ in local_gateway] == expected * attempt
        assert result["success"] == bool(expected_paths and expected_paths[-1] == "/v2/search")
        if result["success"]:
            assert result["data"]["fallback_from"] == "managed_primary"
            assert "local test outage" in result["data"]["backend_error"]
            assert web_tools._get_extract_backend() == selection.get("extract_backend", "firecrawl")
    for path, headers, body in local_gateway:
        if path != "/v2/search":
            managed = path == "/perplexity/search"
            assert body.get("search_type") == ("fast" if managed else None)
            assert body["search_context_size"] == "low"
            assert headers.get("X-Pplx-Integration") == (None if managed else "ocade")


def test_managed_search_without_identity_names_the_gateway(monkeypatch, tmp_path, local_gateway):
    from ocade_cli.config import atomic_config_write
    from tools import web_tools
    from tests.tools.conftest import register_all_web_providers

    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    atomic_config_write(tmp_path / "config.yaml", {"web": {"backend": "gateway", "keyless_rescue": False}})
    monkeypatch.delenv("PERPLEXITY_API_KEY", raising=False)
    monkeypatch.delenv("TOOL_GATEWAY_USER_TOKEN", raising=False)
    register_all_web_providers()

    error = json.loads(web_tools.web_search_tool("local fixture", limit=3))["error"]
    assert "tool gateway is not configured" in error and "ocade tools" in error
    assert "PERPLEXITY_API_KEY" not in error
    assert local_gateway == []


def test_managed_primary_failure_without_a_firecrawl_gateway_is_not_rerouted(monkeypatch, tmp_path, local_gateway):
    """No Firecrawl gateway and no keyless rescue: the managed Perplexity failure is the answer."""
    from ocade_cli.config import atomic_config_write
    from tools import web_tools
    from tests.tools.conftest import register_all_web_providers

    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    atomic_config_write(tmp_path / "config.yaml", {"web": {"backend": "gateway", "keyless_rescue": False}})
    monkeypatch.delenv("PERPLEXITY_API_KEY", raising=False)
    monkeypatch.delenv("FIRECRAWL_GATEWAY_URL", raising=False)
    register_all_web_providers()

    assert json.loads(web_tools.web_search_tool("local fixture", limit=3))["success"] is False
    assert [(path, body.get("search_type")) for path, _, body in local_gateway] == [("/perplexity/search", "fast")]


def test_perplexity_gateway_alone_autodetects_search_only_and_keeps_keyless_rescue(monkeypatch, tmp_path, local_gateway):
    from ocade_cli.config import atomic_config_write
    from plugins.web import keyless_mcp
    from tools import web_tools
    from tests.tools.conftest import register_all_web_providers

    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    atomic_config_write(tmp_path / "config.yaml", {"web": {"keyless_rescue": True}})
    monkeypatch.delenv("PERPLEXITY_API_KEY", raising=False)
    monkeypatch.delenv("FIRECRAWL_GATEWAY_URL", raising=False)
    rescued = {"success": True, "data": {"web": [{"title": "ring", "url": "https://ring.test", "description": "", "position": 1}]}}
    monkeypatch.setattr(keyless_mcp, "search_with_failover", lambda *a, **kw: dict(rescued, data=dict(rescued["data"])))
    register_all_web_providers()

    assert web_tools.check_firecrawl_api_key() is False
    assert web_tools._get_extract_backend() != "perplexity"
    result = json.loads(web_tools.web_search_tool("local fixture", limit=3))
    assert result["data"]["rescued_from"] == "perplexity"
    assert [(path, body.get("search_type")) for path, _, body in local_gateway] == [("/perplexity/search", "fast")]


def test_gateway_eligibility_follows_the_served_profile(monkeypatch, tmp_path, local_gateway):
    """Multiplex A→B→A: only profile A's .env holds the gateway bearer; each profile answers from its own."""
    from agent.secret_scope import set_multiplex_active
    from gateway.run import _profile_runtime_scope
    from tools import web_tools

    root = tmp_path / ".ocade"
    profile_a, profile_b = root / "profiles" / "a", root / "profiles" / "b"
    for home, env in ((profile_a, "TOOL_GATEWAY_USER_TOKEN=token-a\n"), (profile_b, "")):
        home.mkdir(parents=True)
        (home / ".env").write_text(env)
        (home / "config.yaml").write_text("web:\n  keyless_fallback: false\n")
    (root / "config.yaml").write_text("")
    monkeypatch.setenv("OCADE_HOME", str(root))
    monkeypatch.delenv("PERPLEXITY_API_KEY", raising=False)
    monkeypatch.delenv("FIRECRAWL_GATEWAY_URL", raising=False)
    set_multiplex_active(True)
    try:
        seen = []
        for home in (profile_a, profile_b, profile_a):
            with _profile_runtime_scope(home):
                seen.append(web_tools._get_search_backend())
    finally:
        set_multiplex_active(False)
    assert seen[0] == seen[2] == "perplexity"
    assert seen[1] != "perplexity"
