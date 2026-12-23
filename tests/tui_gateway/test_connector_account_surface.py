"""Account-owned connector RPCs come only from the desktop, so their gateway requests
name the ``desktop`` surface even on a backend started without ``OCADE_DESKTOP`` (a URL, SSH-less or
cloud backend the app attached to)."""

import pytest

from tools.connectors import live
from tools.managed_gateway_identity import user_agent
from tui_gateway import server


@pytest.fixture
def remote_backend(monkeypatch):
    monkeypatch.delenv("OCADE_DESKTOP", raising=False)
    monkeypatch.setattr("tools.connectors.connectors_available", lambda: True)
    monkeypatch.setenv("TOOL_GATEWAY_USER_TOKEN", "t")
    live._open.clear()
    yield
    live._open.clear()


def _dispatch(method, params):
    return server.handle_request({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})


def test_account_reads_and_connects_name_the_desktop(remote_backend, monkeypatch):
    agents = []

    class Client:
        def __init__(self, **_):
            pass

        def list_connectors(self):
            agents.append(user_agent())
            return []

        def connections(self, names, **_):
            agents.append(user_agent())
            return {"results": [{"connector": n, "status": "active"} for n in names]}

    monkeypatch.setattr("tools.connectors.gateway.client.ConnectorClient", Client)

    listed = _dispatch("connectors.list", {"owner": {"type": "account"}})
    assert "result" in listed, listed
    connected = _dispatch("connectors.connect", {"owner": {"type": "account"}, "connectors": ["gmail"]})
    assert "result" in connected, connected
    assert user_agent().split(" (")[1].startswith("cli;")  # nothing leaks out of the request
    assert [agent.split(" (")[1].split(";")[0] for agent in agents] == ["desktop", "desktop"]
