"""Behaviour contract for ``POST /api/env/reveal``.

A reveal returns the plaintext of one ``.env`` value. Secret-named values (and
values the Keys page marks as passwords) must never leave the server in
plaintext; non-secret values still reveal; a refused request must not consume
the reveal rate-limit window; and on a gated (non-loopback) dashboard the
route answers only a logged-in gate session.
"""

import pytest
from starlette.testclient import TestClient

from ocade_cli import web_server
from ocade_cli.config import save_env_value
from ocade_cli.web_routers import config_env
from ocade_cli.web_server import _SESSION_HEADER_NAME, _SESSION_TOKEN

from tests.ocade_cli.test_dashboard_auth_middleware import _complete_stub_login
from tests.ocade_cli.test_dashboard_auth_middleware import gated_app as _gated_app_fixture

gated_app = _gated_app_fixture

PLAINTEXT = "plaintext-marker-7f3a9c"
SECRET_NAMES = [
    "TEST_REVEAL_API_KEY",
    "TEST_REVEAL_ACCESS_TOKEN",
    "TEST_REVEAL_CLIENT_SECRET",
    "TEST_REVEAL_DB_PASSWORD",
]


@pytest.fixture(autouse=True)
def _fresh_reveal_window(monkeypatch):
    monkeypatch.setattr(config_env, "_reveal_timestamps", [])


@pytest.fixture
def loopback_client(_isolate_ocade_home):
    client = TestClient(web_server.app)
    client.headers[_SESSION_HEADER_NAME] = _SESSION_TOKEN
    return client


def test_reveal_returns_non_secret_value(loopback_client):
    save_env_value("TEST_REVEAL_SETTING", "visible-setting")
    resp = loopback_client.post("/api/env/reveal", json={"key": "TEST_REVEAL_SETTING"})
    assert resp.status_code == 200
    assert resp.json() == {"key": "TEST_REVEAL_SETTING", "value": "visible-setting"}


@pytest.mark.parametrize("name", SECRET_NAMES)
def test_reveal_refuses_secret_named_value(loopback_client, name):
    save_env_value(name, PLAINTEXT)
    resp = loopback_client.post("/api/env/reveal", json={"key": name})
    assert resp.status_code == 403
    assert PLAINTEXT not in resp.text


def test_reveal_refuses_value_the_keys_page_marks_as_password(loopback_client, monkeypatch):
    save_env_value("TEST_REVEAL_SETTING", PLAINTEXT)
    monkeypatch.setitem(config_env.OPTIONAL_ENV_VARS, "TEST_REVEAL_SETTING", {"password": True})
    resp = loopback_client.post("/api/env/reveal", json={"key": "TEST_REVEAL_SETTING"})
    assert resp.status_code == 403
    assert PLAINTEXT not in resp.text


def test_refused_secret_reveals_do_not_consume_rate_window(loopback_client):
    save_env_value("TEST_REVEAL_API_KEY", PLAINTEXT)
    save_env_value("TEST_REVEAL_SETTING", "visible-setting")
    for _ in range(config_env._REVEAL_MAX_PER_WINDOW + 2):
        assert loopback_client.post("/api/env/reveal", json={"key": "TEST_REVEAL_API_KEY"}).status_code == 403
    resp = loopback_client.post("/api/env/reveal", json={"key": "TEST_REVEAL_SETTING"})
    assert resp.status_code == 200


def test_gated_dashboard_reveals_non_secret_only_to_logged_in_session(gated_app):
    save_env_value("TEST_REVEAL_SETTING", "visible-setting")
    save_env_value("TEST_REVEAL_API_KEY", PLAINTEXT)
    anonymous = TestClient(web_server.app, base_url="https://fly-app.fly.dev")
    assert anonymous.post("/api/env/reveal", json={"key": "TEST_REVEAL_SETTING"}).status_code == 401

    _complete_stub_login(gated_app)
    resp = gated_app.post("/api/env/reveal", json={"key": "TEST_REVEAL_SETTING"})
    assert resp.status_code == 200
    resp = gated_app.post("/api/env/reveal", json={"key": "TEST_REVEAL_API_KEY"})
    assert resp.status_code == 403
    assert PLAINTEXT not in resp.text
