"""#160843 — a JWKS fetch that fails is not repeated on every request.

PyJWKClient caches only a successful key fetch, so while a firewall refused the identity provider's
JWKS every bearer request fetched it again (about 1,200 refused lookups in
40 minutes in the report), which keeps such a block in place. Real ``SelfHostedOIDCProvider``
against a real local HTTP JWKS endpoint that answers 403, then recovers.
"""
from __future__ import annotations

import json
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

import plugins.dashboard_auth._shared as shared
import plugins.dashboard_auth.self_hosted as oidc_plugin
from ocade_cli.dashboard_auth import ProviderError

_CLIENT_ID = "backoff-dashboard"
_KID = "idp-k1"


@contextmanager
def _idp():
    """An IdP (discovery + JWKS) whose JWKS answer the test flips; yields ``(url, state)``."""
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = {**json.loads(RSAAlgorithm.to_jwk(private.public_key())), "kid": _KID, "use": "sig", "alg": "RS256"}
    state = {"blocked": True, "hits": 0, "private": private}
    base = ""

    class _H(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path.endswith("/openid-configuration"):
                return self._json(200, {"issuer": base, "authorization_endpoint": f"{base}/authorize",
                                        "token_endpoint": f"{base}/token", "jwks_uri": f"{base}/jwks"})
            state["hits"] += 1
            return self._json(403, {"error": "denied"}) if state["blocked"] else self._json(200, {"keys": [jwk]})

        def _json(self, status, payload):
            body = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), _H)
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        yield base, state
    finally:
        srv.shutdown()
        srv.server_close()


def _mint(url: str, private) -> str:
    now = int(time.time())
    claims = {"iss": url, "aud": _CLIENT_ID, "sub": "usr_abc", "iat": now, "exp": now + 900}
    return jwt.encode(claims, private, algorithm="RS256", headers={"kid": _KID})


def test_refused_jwks_is_fetched_once_per_backoff_window_then_recovers(monkeypatch):
    # The back-off reads its own clock; the test moves it instead of waiting, so a slow runner
    # cannot let the window lapse between checks.
    clock = SimpleNamespace(now=1000.0)
    monkeypatch.setattr(shared, "time", SimpleNamespace(monotonic=lambda: clock.now), raising=False)
    with _idp() as (url, state):
        provider = oidc_plugin.SelfHostedOIDCProvider(issuer=url, client_id=_CLIENT_ID)
        token = _mint(url, state["private"])
        for _ in range(8):
            with pytest.raises(ProviderError):
                provider.verify_session(access_token=token)
        assert state["hits"] == 1

        state["blocked"] = False
        clock.now += 29
        with pytest.raises(ProviderError):
            provider.verify_session(access_token=token)
        assert state["hits"] == 1

        clock.now += 2
        session = provider.verify_session(access_token=token)
        assert session is not None and session.user_id == "usr_abc"
        assert state["hits"] == 2
