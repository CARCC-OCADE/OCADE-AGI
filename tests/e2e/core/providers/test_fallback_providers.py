"""Provider fallback (``fallback_providers``) through REAL ``ocade -z`` processes.

Two loopback fakes stand in for two vendors: the primary and the fallback. Everything
between the CLI and those sockets is real Ocade: config loading, credential resolution,
the retry ladder, fallback activation and the fallback client.

Proven here:

* a primary that answers turn 1 and then every request with 503 is tried on turn 2
  (a ``--resume``), then that turn is answered by the configured fallback, which receives
  the FULL conversation (system prompt, turn 1's prompt and answer, turn 2's prompt) and is
  reported as the model that served the turn;
* a primary whose credentials cannot be resolved walks ``fallback_providers`` at
  resolution time: a MiniMax OAuth refresh answered with 5xx (an ``AuthError``) does,
  and one that cannot connect at all (an outage: connection refused) must too (#120608).
"""

from __future__ import annotations

import json
import socket
import sys
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Iterator

import pytest

from tests.e2e.core.providers._openai_helpers import (
    Home,
    bounded_turn,
    bug_assertions,
    chat_messages,
    custom_chat_config,
    db_messages,
)
from tests.fakes.fake_llm_provider import FakeLLMServer
from tests.fakes.providers.chat_variants import CError, CText, FakeChatVariantServer

pytestmark = pytest.mark.skipif(not sys.platform.startswith("linux"), reason="subprocess harness is Linux-gated")

# Scenario -> (pattern, "#issue one-line symptom") for scenarios red on origin/main: a
# KnownBugError from bug_assertions() matching the pattern XFAILs the cell (known_gate).
KNOWN: dict[str, tuple[str, str]] = {
    "unreachable_idp_falls_back": (
        r"(?s)fallback_providers never consulted: .*\[Errno 111\] Connection refused",
        "#120608 transport error during credential resolution skips fallback_providers"),
}

FALLBACK_MODEL = "fallback-model"
PROMPT = "CANARY-PROMPT say hello"
FIRST_PROMPT = "CANARY-FIRST what is two plus two"
# A primary that is never abandoned for the fallback keeps backing off for minutes, so a
# turn overrunning this is a HarnessError (a real failure even under a KNOWN entry).
TURN_BUDGET = 45.0


def _fallback_entry(fallback: FakeLLMServer) -> list[dict]:
    return [{"provider": "custom", "model": FALLBACK_MODEL, "base_url": fallback.base_url}]


def _user_texts(body: dict) -> list[str]:
    return [str(m.get("content")) for m in chat_messages(body, "user")]


def _turns(body: dict) -> list[tuple[str, str]]:
    """``(role, text)`` of every non-system message: the conversation a request carries."""
    return [(m["role"], str(m.get("content") or "")) for m in chat_messages(body) if m.get("role") != "system"]


def test_persistent_primary_503_is_answered_by_fallback_with_full_conversation(tmp_path) -> None:
    def answer_once_then_503(_record: dict) -> CText | CError:
        if not primary.main_records()[:-1]:  # this request is the only one so far: turn 1
            return CText("FIRST-ON-PRIMARY")
        return CError(503, "Service temporarily unavailable", code="service_unavailable")

    with FakeChatVariantServer(answer_once_then_503) as primary, \
            FakeLLMServer(default_text="FROM-FALLBACK") as fallback:
        cfg = custom_chat_config(primary.base_url)
        cfg["fallback_providers"] = _fallback_entry(fallback)
        h = Home(tmp_path).write(cfg, {"OPENAI_API_KEY": "sk-fake"})
        first = bounded_turn(h, FIRST_PROMPT, TURN_BUDGET)
        assert first.proc.returncode == 0 and first.stdout.strip() == "FIRST-ON-PRIMARY", first.describe()
        run = bounded_turn(h, PROMPT, TURN_BUDGET, resume=first.session_id)
        primary_mains = primary.main_requests()
        fallback_mains = fallback.main_requests()

    assert run.proc.returncode == 0 and run.stdout.strip() == "FROM-FALLBACK", run.describe()
    assert len(primary_mains) >= 2, "the primary was never tried on turn 2"
    assert fallback_mains, f"fallback never received a request: {run.describe()}"
    fb = fallback_mains[0]
    assert fb.get("model") == FALLBACK_MODEL, fb.get("model")
    # The fallback gets the whole conversation, not just the prompt that failed over.
    system = chat_messages(fb, "system")
    assert system and str(system[0].get("content") or "").strip() and chat_messages(fb)[0] is system[0], (
        f"fallback request carries no leading system prompt: {chat_messages(fb)[:1]}")
    want = [("user", FIRST_PROMPT), ("assistant", "FIRST-ON-PRIMARY"), ("user", PROMPT)]
    canaries = [(role, next((w for _r, w in want if w in text), None)) for role, text in _turns(fb)]
    assert [c for c in canaries if c[1]] == want, _turns(fb)
    # Exactly what the primary was last asked, minus nothing.
    assert _turns(fb) == _turns(primary_mains[-1]), (_turns(fb), _turns(primary_mains[-1]))
    assert run.usage.get("model") == FALLBACK_MODEL, run.describe()
    answers = [r for r in db_messages(h, run.session_id)
               if r["role"] == "assistant" and "FROM-FALLBACK" in (r.get("content") or "")]
    assert len(answers) == 1, db_messages(h, run.session_id)


# OAuth credential-resolution outage (#120608) ------------------------------------


def _expired_minimax_auth(auth_url: str) -> dict:
    """An auth.json whose MiniMax access token expired an hour ago but whose refresh token is fine:
    the next turn must redeem it at ``auth_url`` before any inference call."""
    iso = time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(time.time() - 3600))
    return {"version": 1, "active_provider": "minimax-oauth", "providers": {"minimax-oauth": {
        "portal_base_url": auth_url, "inference_base_url": f"http://127.0.0.1:{_closed_port()}/anthropic",
        "client_id": "oauth-e2e-client", "token_type": "Bearer", "scope": "group_id profile", "region": "global",
        "access_token": "mm-expired-access", "refresh_token": "refresh-e2e", "expires_at": iso,
    }}}


def _closed_port() -> int:
    """A loopback port nothing listens on: connecting is refused immediately."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class _Idp5xx(BaseHTTPRequestHandler):
    """An identity provider that is up but failing: every token refresh gets a 503 OAuth error body."""

    hits: list[str] = []

    def log_message(self, *_a: object) -> None:
        pass

    def do_POST(self) -> None:
        self.hits.append(self.path)
        body = json.dumps({"error": "server_error", "error_description": "auth service overloaded"}).encode()
        self.send_response(503)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


@contextmanager
def _idp(kind: str) -> Iterator[tuple[str, list[str]]]:
    """``(auth_base_url, refresh_paths_hit)``: a 5xx-answering identity provider or a refused port."""
    if kind == "refused":
        yield f"http://127.0.0.1:{_closed_port()}", []
        return
    handler = type("Idp", (_Idp5xx,), {"hits": []})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}", handler.hits
    finally:
        server.shutdown()
        server.server_close()


@pytest.mark.parametrize("idp_kind", [
    pytest.param("5xx", id="idp_5xx"),
    pytest.param("refused", id="idp_refused"),
])
def test_primary_credential_resolution_failure_falls_back(tmp_path, idp_kind: str) -> None:
    dead = f"http://127.0.0.1:{_closed_port()}"
    with _idp(idp_kind) as (idp_url, idp_hits), FakeLLMServer(default_text="FROM-FALLBACK") as fallback:
        env = {
            # Nothing may reach a real vendor host; the loopback fakes stay direct.
            "HTTPS_PROXY": dead, "HTTP_PROXY": dead, "NO_PROXY": "127.0.0.1,localhost",
        }
        cfg = {"model": {"provider": "minimax-oauth", "default": "MiniMax-M2", "context_length": 128000},
               "fallback_providers": _fallback_entry(fallback)}
        h = Home(tmp_path).write(cfg, {"OPENAI_API_KEY": "sk-fake"}, auth=_expired_minimax_auth(idp_url))
        run = bounded_turn(h, PROMPT, TURN_BUDGET, env=env)
        fallback_mains = fallback.main_requests()

    if idp_kind == "5xx":
        assert "/oauth/token" in idp_hits, f"precondition: the expired token was never refreshed: {run.describe()}"
    scenario = "unreachable_idp_falls_back" if idp_kind == "refused" else f"idp_{idp_kind}"
    with bug_assertions(KNOWN, scenario):
        assert fallback_mains, f"fallback_providers never consulted: {run.describe()}"
        assert any(PROMPT in t for t in _user_texts(fallback_mains[0])), fallback_mains[0].get("messages")
        assert run.proc.returncode == 0 and run.stdout.strip() == "FROM-FALLBACK", run.describe()
        assert run.usage.get("model") == FALLBACK_MODEL, run.describe()
