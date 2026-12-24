"""#94558 — a non-JWT bearer must not be reported as "Auth provider unreachable".

Hosted agents answered every opaque/peer bearer on the gated API with a fast HTTP 503
``{"detail": "Auth provider '...' unreachable"}`` while the identity provider was perfectly healthy:
the JWT check folded *every* ``PyJWKClient`` failure — including ``DecodeError('Not enough
segments')`` for a token that is not a JWT at all — into ``ProviderError``. Only a transport failure
fetching the JWKS is "unreachable"; anything else means "not my token" (``verify_session`` -> None ->
401 / next provider).

The same 503 later came back for well-signed JWTs this dashboard does not accept: a token minted for
another client (``aud``) or by another issuer (``iss``), and a ``kid`` the reachable JWKS does not hold.

Real ``SelfHostedOIDCProvider``, a real local HTTP identity provider (reachable case) or a closed
port (unreachable), and the real gated web_server app for the HTTP-level assertion.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import MagicMock, patch

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm
from starlette.testclient import TestClient

from ocade_cli import web_server
from ocade_cli.dashboard_auth import (
    InvalidCodeError,
    ProviderError,
    classify_jwks_lookup_error,
    clear_providers,
    register_provider,
)
from ocade_cli.dashboard_auth.cookies import SESSION_AT_COOKIE, SESSION_RT_COOKIE
import plugins.dashboard_auth.self_hosted as oidc_plugin

OPAQUE_PEER_KEY = "hk_live_opaque_peer_key_0123456789abcdef"
# Well-formed RS256 JWT header with an unknown kid, bogus payload/signature.
FOREIGN_KID_JWT = "eyJhbGciOiJSUzI1NiIsImtpZCI6Inp6eiJ9.e30.sig"


_CLIENT_ID = "test-dashboard"
_KID = "idp-k1"
_CLOSED_PORT = "http://127.0.0.1:9"  # discard port: connection refused


def _discovery_doc(issuer: str, *, jwks_base: str = "") -> dict[str, str]:
    return {"issuer": issuer, "authorization_endpoint": f"{issuer}/authorize", "token_endpoint": f"{issuer}/token",
            "jwks_uri": f"{jwks_base or issuer}/jwks"}


@contextmanager
def _serve_jwks(keys: list[dict]):
    """A reachable identity provider on loopback publishing ``keys``; yields its issuer URL."""

    class _H(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.end_headers()
            body = _discovery_doc(url) if self.path.endswith("/openid-configuration") else {"keys": keys}
            self.wfile.write(json.dumps(body).encode())

        def log_message(self, *a):  # silence
            pass

    srv = HTTPServer(("127.0.0.1", 0), _H)
    url = f"http://127.0.0.1:{srv.server_address[1]}"
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        yield url
    finally:
        srv.shutdown()
        srv.server_close()


@pytest.fixture(scope="module")
def empty_jwks_server():
    """A reachable JWKS endpoint that knows no keys."""
    with _serve_jwks([]) as url:
        yield url


@pytest.fixture(scope="module")
def idp():
    """A reachable IdP publishing one signing key; yields ``(url, private_key)``."""
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    jwk = {**json.loads(RSAAlgorithm.to_jwk(private.public_key())),
           "kid": _KID, "use": "sig", "alg": "RS256"}
    with _serve_jwks([jwk]) as url:
        yield url, private


def _mint(idp, *, aud=_CLIENT_ID, kid=_KID, **extra) -> str:
    url, private = idp
    now = int(time.time())
    claims = {"iss": url, "aud": aud, "sub": "usr_abc", "iat": now, "exp": now + 900, **extra}
    return jwt.encode(claims, private, algorithm="RS256", headers={"kid": kid})


def _oidc(issuer: str) -> oidc_plugin.SelfHostedOIDCProvider:
    return oidc_plugin.SelfHostedOIDCProvider(issuer=issuer, client_id=_CLIENT_ID)


def _oidc_with_dead_jwks(issuer: str = _CLOSED_PORT) -> oidc_plugin.SelfHostedOIDCProvider:
    """A provider whose discovery document is known but whose JWKS cannot be fetched."""
    provider = _oidc(issuer)
    provider._discovery = {**_discovery_doc(issuer, jwks_base=_CLOSED_PORT), "revocation_endpoint": "",
                           "token_endpoint_auth_methods_supported": []}
    provider._discovery_fetched_at = time.time()
    return provider


# ── classifier ────────────────────────────────────────────────────────────

def test_classifier_maps_transport_failure_to_provider_error():
    exc = jwt.PyJWKClientConnectionError("Fail to fetch data from the url")
    assert isinstance(classify_jwks_lookup_error(exc), ProviderError)


@pytest.mark.parametrize(
    "exc",
    [
        jwt.DecodeError("Not enough segments"),
        jwt.PyJWKSetError("The JWK Set did not contain any keys"),
        jwt.InvalidTokenError("bad"),
    ],
)
def test_classifier_maps_unverifiable_token_to_invalid_code(exc):
    assert isinstance(classify_jwks_lookup_error(exc), InvalidCodeError)


def test_classifier_keeps_bare_jwk_client_error_as_provider_fault():
    assert isinstance(classify_jwks_lookup_error(jwt.PyJWKClientError("weird JWKS shape")), ProviderError)


# ── OIDC provider ─────────────────────────────────────────────────────────

def test_opaque_bearer_with_healthy_idp_is_not_unreachable(empty_jwks_server):
    provider = _oidc(empty_jwks_server)
    assert provider.verify_session(access_token=OPAQUE_PEER_KEY) is None


def test_foreign_kid_jwt_with_healthy_idp_is_not_unreachable(empty_jwks_server):
    provider = _oidc(empty_jwks_server)
    assert provider.verify_session(access_token=FOREIGN_KID_JWT) is None


def test_unknown_kid_against_populated_jwks_is_not_unreachable(idp):
    """The JWKS was fetched fine; it just has no key for this kid (rotated out, or a forged
    header). That is an unverifiable token, not an unreachable provider."""
    provider = _oidc(idp[0])
    assert provider.verify_session(access_token=_mint(idp, kid="rotated-out")) is None


def test_real_jwt_with_unreachable_idp_still_raises_provider_error():
    provider = _oidc_with_dead_jwks()
    with pytest.raises(ProviderError):
        provider.verify_session(access_token=FOREIGN_KID_JWT)


def test_opaque_bearer_with_unreachable_idp_is_still_just_not_ours():
    """No network call is even needed to know an opaque string is not our JWT."""
    provider = _oidc_with_dead_jwks()
    assert provider.verify_session(access_token=OPAQUE_PEER_KEY) is None


# ── HTTP level: the gated API answers 401, not 503 ────────────────────────

@contextmanager
def _gated_app(provider):
    """The real gated dashboard app with only ``provider`` registered."""
    clear_providers()
    keys = ("bound_host", "bound_port", "auth_required")
    prev = {k: getattr(web_server.app.state, k, None) for k in keys}
    web_server.app.state.bound_host = "agent.example.test"
    web_server.app.state.bound_port = 443
    web_server.app.state.auth_required = True
    register_provider(provider)
    try:
        yield TestClient(web_server.app, base_url="https://agent.example.test")
    finally:
        clear_providers()
        for k, v in prev.items():
            setattr(web_server.app.state, k, v)


@pytest.fixture
def gated_empty(empty_jwks_server):
    with _gated_app(_oidc(empty_jwks_server)) as client:
        yield client


@pytest.fixture
def gated_idp(idp):
    with _gated_app(_oidc(idp[0])) as client:
        yield client


def test_gated_api_rejects_opaque_bearer_with_401_not_503(gated_empty):
    r = gated_empty.get("/api/auth/me", headers={"Authorization": f"Bearer {OPAQUE_PEER_KEY}"})
    assert r.status_code != 503, r.text
    assert r.status_code == 401
    assert "unreachable" not in r.text.lower()


def test_gated_api_rejects_opaque_cookie_with_401_not_503(gated_empty):
    gated_empty.cookies.set(f"__Host-{SESSION_AT_COOKIE}", OPAQUE_PEER_KEY)
    r = gated_empty.get("/api/auth/me")
    assert r.status_code != 503, r.text
    assert "unreachable" not in r.text.lower()


def _bearer(client, token):
    return client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})


def test_gated_api_accepts_own_idp_token(gated_idp, idp):
    assert _bearer(gated_idp, _mint(idp)).status_code == 200


@pytest.mark.parametrize("token_kwargs", [
    pytest.param({"aud": "other-dashboard"}, id="other-client-aud"),
    pytest.param({"iss": "https://other-idp.example"}, id="other-issuer"),
    pytest.param({"kid": "rotated-out"}, id="unknown-kid"),
])
def test_gated_api_rejects_foreign_idp_jwt_bearer_with_401_not_503(gated_idp, idp, token_kwargs):
    r = _bearer(gated_idp, _mint(idp, **token_kwargs))
    assert r.status_code == 401, r.text
    assert r.json()["reason"] == "invalid_or_expired_session"


def test_gated_api_foreign_idp_jwt_cookie_is_401_not_503(gated_idp, idp):
    """Cookie path: a foreign access-token cookie with no refresh token is a signed-out 401."""
    gated_idp.cookies.set(f"__Host-{SESSION_AT_COOKIE}", _mint(idp, aud="other-dashboard"))
    r = gated_idp.get("/api/auth/me")
    assert r.status_code == 401, r.text
    assert r.json()["reason"] == "invalid_or_expired_session"


def test_gated_api_refresh_minting_foreign_token_is_401_not_503(gated_idp, idp):
    """Cookie path with a refresh token: the rotated token the IdP hands back does not verify
    here, so the provider rejects the RT (signed-out 401), never a 503 or an uncaught 500."""
    foreign = _mint(idp, aud="other-dashboard")
    grant = MagicMock(status_code=200, headers={"content-type": "application/json"})
    grant.json.return_value = {"access_token": "opaque", "id_token": foreign, "token_type": "Bearer", "refresh_token": "rt2"}
    # The __Host- names the server sets over HTTPS (bare names are not read there, #136772).
    gated_idp.cookies.set(f"__Host-{SESSION_AT_COOKIE}", foreign)
    gated_idp.cookies.set(f"__Host-{SESSION_RT_COOKIE}", "rt-old")
    with patch("plugins.dashboard_auth._shared.httpx.post", return_value=grant) as post:
        r = gated_idp.get("/api/auth/me")
    assert post.called
    assert r.status_code == 401, r.text
    assert r.json()["reason"] == "invalid_or_expired_session"


def test_forged_alg_with_published_kid_is_rejected_without_a_drift_warning(idp, caplog):
    """The drift WARNING is reserved for aud/iss mismatches, which PyJWT reports only after the
    signature verified. A forged token naming the published kid with another alg is rejected
    before any signature check: a 401, and no attacker-sized log line."""
    forged = jwt.encode({"iss": "x" * 4000, "aud": "y"}, "k" * 32, algorithm="HS256", headers={"kid": _KID})
    provider = _oidc(idp[0])
    with caplog.at_level(logging.WARNING, logger="plugins.dashboard_auth._shared"):
        assert provider.verify_session(access_token=forged) is None
    assert "verification failed" not in caplog.text


def test_gated_api_unreachable_jwks_is_still_503(idp):
    """The outage contract is kept: a JWKS that cannot be fetched stays a 503."""
    with _gated_app(_oidc_with_dead_jwks(idp[0])) as client:
        assert _bearer(client, _mint(idp)).status_code == 503
