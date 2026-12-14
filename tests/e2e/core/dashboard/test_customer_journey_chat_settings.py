"""Customer journey: start the dashboard, open Chat, ask, get the reply, then open Settings.

What a user does on a fresh install, end to end, against the REAL ``ocade dashboard`` process:
  1. start the dashboard with HOME/OCADE_HOME in a temp sandbox (never ``~/.ocade``);
  2. load the chat page (``/chat``) and attach the embedded TUI over ``/api/pty``;
  3. send a message; the stubbed provider (``FakeLLMServer``) receives it and the reply is shown
     on screen and persisted in the profile's ``state.db``;
  4. open Settings: ``/api/config`` shows the profile's model, and no secret leaks through the
     settings payloads.

Skipped when the Ink TUI is not built (``cd ui-tui && pnpm run build``); set
``OCADE_E2E_REQUIRE_TUI=1`` to make a missing TUI a failure instead.
"""

from __future__ import annotations

import os
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

from tests.fakes.fake_llm_provider import Text

from . import _helpers as H
from ._pty_helpers import ProcessLedger, WsTerm, poll

pytestmark = pytest.mark.skipif(not sys.platform.startswith("linux"), reason="POSIX PTY dashboard")

_CANARY = re.compile(r"canary-[0-9a-f]{12}")
ROWS, COLS = 40, 120
TURN_TIMEOUT = 90.0


def _require_tui() -> None:
    if shutil.which("node") and (H.REPO_ROOT / "ui-tui" / "dist" / "entry.js").is_file():
        return
    if os.environ.get("OCADE_E2E_REQUIRE_TUI") == "1":
        pytest.fail("ui-tui/dist/entry.js or node missing but OCADE_E2E_REQUIRE_TUI=1")
    pytest.skip("Ink TUI not built (cd ui-tui && pnpm run build) or node missing")


def _private_tui(tmp_path: Path) -> Path:
    """A private, syntax-checked copy of the prebuilt TUI bundle, handed to the dashboard as
    ``OCADE_TUI_DIR``. On a source checkout each PTY spawn would otherwise rebuild
    ``ui-tui/dist/entry.js`` in place (see test_dashboard_pty.py, #121286)."""
    src = H.REPO_ROOT / "ui-tui" / "dist" / "entry.js"
    dst = tmp_path / "tui" / "dist" / "entry.js"
    dst.parent.mkdir(parents=True)
    (dst.parent.parent / "package.json").write_text('{"type": "module"}\n', encoding="utf-8")

    def copied_intact() -> bool:
        shutil.copyfile(src, dst)
        return subprocess.run([shutil.which("node") or "node", "--check", str(dst)], capture_output=True,
                              timeout=60, stdin=subprocess.DEVNULL, check=False).returncode == 0
    poll(copied_intact, 180, "an intact copy of ui-tui/dist/entry.js", interval=1.0)
    return dst.parent.parent


def _last_user_text(body: dict) -> str:
    users = [m for m in body.get("messages", []) if m.get("role") == "user"]
    content = users[-1].get("content") if users else ""
    if isinstance(content, list):
        return " ".join(str(part.get("text", "")) for part in content if isinstance(part, dict))
    return str(content or "")


def _reply(p: H.Profile, canary: str) -> str:
    return f"journey-reply-from-{p.name}-{p.tag} ack-{canary}"


def _responder(p: H.Profile):
    """The stubbed model answers every main turn with the canary it was sent, tagged per profile."""
    def respond(record: dict) -> Text:
        m = _CANARY.search(_last_user_text(record["body"]))
        return Text(_reply(p, m.group(0) if m else "none"))
    return respond


def _wait_composer(term: WsTerm, ledger: ProcessLedger) -> None:
    def ready() -> bool:
        s = term.text()
        return term.closed or ("❯" in s and "Session:" in s
                               and "startingagent" not in s and "summoningocade" not in s)
    try:
        poll(ready, 120, "the chat composer to be ready")
        assert not term.closed, f"chat socket closed (code={term.close_code}) during TUI startup"
    except AssertionError as exc:
        raise AssertionError(f"{exc}\n--- screen ---\n{term.dump()}") from None
    term.wait_quiet(0.5)
    ledger.snapshot()


@pytest.fixture
def journey(tmp_path: Path):
    _require_tui()
    tui_dir = _private_tui(tmp_path)
    sb = H.make_sandbox(tmp_path, ("default",), responder=_responder)
    dash = H.Dashboard(sb, tmp_path / "dashboard.log", extra_env={"OCADE_TUI_DIR": str(tui_dir)})
    ledger = ProcessLedger(dash.proc.pid)
    try:
        yield sb, dash, ledger
    finally:
        try:
            dash.close()
        finally:
            sb.finish(ledger.identities)


def _chat_and_reply(dash: H.Dashboard, ledger: ProcessLedger, p: H.Profile) -> str:
    """Steps 2-3: attach the embedded chat, send a message, return the canary that was sent."""
    canary = f"canary-{secrets.token_hex(6)}"
    term = WsTerm(dash.ws_url("/api/pty", token=dash.token, attach=f"journey-{secrets.token_hex(6)}",
                              channel="journey"), rows=ROWS, cols=COLS)
    try:
        _wait_composer(term, ledger)
        term.submit(f"please echo {canary}")
        term.wait_for(_reply(p, canary), timeout=TURN_TIMEOUT)
        assert not term.closed, f"chat socket closed after the reply (code={term.close_code})"
    finally:
        term.close()
    ledger.snapshot()

    assert p.srv is not None
    turns = [r for r in p.srv.requests if r["kind"] == "main" and canary in _last_user_text(r["body"])]
    assert turns, f"the stubbed provider never received the message carrying {canary}"
    assert turns[0]["auth"] == f"Bearer {p.provider_key}", f"turn authenticated with {turns[0]['auth']!r}"
    assert turns[0]["body"].get("model") == p.model, f"turn used model {turns[0]['body'].get('model')!r}"
    poll(lambda: H.db_rows(p.db, "SELECT 1 FROM messages WHERE role = 'user' AND content LIKE ?",
                           (f"%{canary}%",)) if p.db.exists() else [],
         TURN_TIMEOUT, f"{canary} persisted in the profile's state.db")
    return canary


def _open_settings(dash: H.Dashboard, p: H.Profile) -> None:
    """Step 4: the Settings page reads config and env; the profile's model shows, no secret does."""
    cfg = dash.ok("GET", "/api/config")
    assert cfg.get("model") == p.model, f"settings show model {cfg.get('model')!r}, not {p.model!r}"
    env = dash.request("GET", "/api/env")
    assert env.status_code == 200, f"GET /api/env -> {env.status_code} {env.text[:300]}"
    for name, body in (("/api/config", H.json_blob(cfg)), ("/api/env", env.text)):
        assert p.provider_key not in body, f"{name} leaked the provider key in plain text"


def test_customer_journey_chat_reply_then_settings(journey) -> None:
    sb, dash, ledger = journey
    p = sb.profiles["default"]

    page = dash.http.get("/chat")
    assert page.status_code == 200 and dash.token in page.text, (
        f"/chat did not serve the SPA shell with the session token: {page.status_code}")

    _chat_and_reply(dash, ledger, p)
    _open_settings(dash, p)

    assert dash.proc.poll() is None, f"dashboard died during the journey:\n{dash.log_tail()}"
