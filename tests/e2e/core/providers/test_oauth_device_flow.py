"""RFC 8628 device-code login: the real ``ocade auth add xai-oauth`` CLI against a fake vendor.

The vendor's OAuth host is hardcoded, so the child reaches the fake through
``TLSInterceptProxy``; the fake is the only thing not ours. Poll arrival times are
recorded SERVER-side, so the gaps are what the vendor would observe.
"""

from __future__ import annotations

import sys
import time
from dataclasses import dataclass

import pytest

from tests.e2e.core._pending_fixes import known_gate
from tests.e2e.core.providers._oauth_helpers import kill_tagged, make_home, run_ocade
from tests.fakes.providers.oauth_token_server import OAuthTokenServer, TLSInterceptProxy, make_test_ca, unsigned_jwt

pytestmark = pytest.mark.skipif(not sys.platform.startswith("linux"), reason="tagged-tree cleanup uses /proc")

OAUTH_HOST = "auth.x.ai"
OPENROUTER_ROW = {"id": "or-1", "label": "openrouter-key", "auth_type": "api_key", "priority": 0,
                  "source": "manual", "access_token": "sk-or-untouched", "base_url": "https://openrouter.ai/api/v1"}
PENDING, SLOW_DOWN, APPROVE = "authorization_pending", "slow_down", "approve"
# Scheduler/request latency only ever makes a gap LONGER; this absorbs clock granularity.
SLACK_S = 0.1


@dataclass(frozen=True)
class Case:
    interval: int
    script: tuple[str, ...]


CASES: dict[str, Case] = {
    # The baseline contract: every pending answer is followed by a wait, the login completes, the pair persists.
    "pending_waits_interval": Case(1, (PENDING, PENDING, APPROVE)),
    "honors_server_interval": Case(3, (PENDING, PENDING, APPROVE)),
    "slow_down_adds_five_seconds": Case(1, (PENDING, SLOW_DOWN, PENDING, APPROVE)),
}

class PolledFasterThanAllowed(AssertionError):
    """Raised ONLY at the poll-cadence assertion, the signature of #121254.

    It is the type ``known_gate`` accepts: a failed login, a wrong poll count or a timeout is a
    real failure even in a KNOWN cell."""


# Red on main for a tracked, open bug: case -> (the bug's own failure-message pattern, reason).
KNOWN: dict[str, tuple[str, str]] = {
    "slow_down_adds_five_seconds": (
        r"client polled faster than the server allows \(server interval 1s, .*'slow_down'.*"
        r"required at least \[1\.0, 6\.0, 6\.0\]",
        "#121254 slow_down grows the poll interval by 1s, RFC 8628 3.5 requires +5s"),
}


def expected_min_gaps(case: Case) -> list[float]:
    """RFC 8628 3.5: wait ``interval`` between polls; each slow_down adds 5 s for good."""
    gaps, interval = [], case.interval
    for step in case.script[:-1]:
        if step == SLOW_DOWN:
            interval += 5
        gaps.append(float(interval))
    return gaps


@pytest.mark.parametrize("name", list(CASES))
def test_device_code_login_poll_cadence(name: str, tmp_path) -> None:
    case = CASES[name]
    fh = make_home(tmp_path)
    fh.write_auth({"version": 1, "credential_pool": {"openrouter": [OPENROUTER_ROW]}})
    srv = OAuthTokenServer(access_token_factory=lambda n: unsigned_jwt(
        {"scope": "api:access", "exp": int(time.time()) + 3600, "sub": f"user-{n}"})).start()
    flow = srv.start_device_flow(interval=case.interval, script=list(case.script))
    ca = make_test_ca(tmp_path / "ca", [OAUTH_HOST])
    proxy = TLSInterceptProxy(srv, ca, [OAUTH_HOST]).start()
    loopback = "127.0.0.1,localhost"
    env = {"HTTPS_PROXY": proxy.url, "https_proxy": proxy.url, "NO_PROXY": loopback, "no_proxy": loopback,
           "SSL_CERT_FILE": str(ca.ca_pem)}
    try:
        proc = run_ocade(fh, ["auth", "add", "xai-oauth", "--type", "oauth", "--no-browser"], extra_env=env, timeout=90)
    finally:
        kill_tagged(fh.tag)
        proxy.stop()
        srv.stop()
    out = f"exit={proc.returncode}\nstdout:\n{proc.stdout[-2000:]}\nstderr:\n{proc.stderr[-2000:]}"

    assert proc.returncode == 0, f"login failed\n{out}"
    assert flow.user_code in proc.stdout, f"user code never shown to the user\n{out}"
    assert srv.device_requests == 1, f"expected one device authorization request\n{out}"
    assert len(flow.polls) == len(case.script), (
        f"expected {len(case.script)} token polls (script {case.script}), got {len(flow.polls)}\n{out}")
    approved = [g for g in srv.grants if g.issued_refresh_token]
    assert len(approved) == 1
    store = fh.read_auth().get("credential_pool", {})
    pool = store.get("xai-oauth") or []
    assert [(e.get("access_token"), e.get("refresh_token")) for e in pool] == [
        (approved[0].issued_access_token, approved[0].issued_refresh_token)], (
        f"auth.json does not hold the tokens the vendor issued: {pool}")
    assert [r.get("access_token") for r in store.get("openrouter") or []] == [OPENROUTER_ROW["access_token"]], (
        "login clobbered an unrelated credential_pool row")

    gaps = [round(b - a, 3) for a, b in zip(flow.polls, flow.polls[1:])]
    if SLOW_DOWN in case.script:
        at = case.script.index(SLOW_DOWN)
        assert all(g >= gaps[0] + 0.9 for g in gaps[at:]), f"slow_down did not grow the poll interval: {gaps}"
    want = expected_min_gaps(case)
    short = [(i, got, need) for i, (got, need) in enumerate(zip(gaps, want)) if got + SLACK_S < need]
    with known_gate(KNOWN, name, raises=PolledFasterThanAllowed):
        if short:
            raise PolledFasterThanAllowed(
                f"client polled faster than the server allows (server interval {case.interval}s, script {case.script}): "
                f"observed gaps {gaps}, required at least {want}; short polls (index, got, need): {short}")
