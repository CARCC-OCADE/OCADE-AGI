"""Helpers for tests that run as (or beside) the local Desktop's backend."""

from __future__ import annotations

import base64
import json
import time


def make_jwt(**claims) -> str:
    """Unsigned JWT-shaped bearer: the client only decodes claims."""
    def seg(obj):
        return base64.urlsafe_b64encode(json.dumps(obj).encode()).rstrip(b"=").decode()
    payload = {"sub": "user:1", "client_id": "test-client", "scope": "inference:invoke",
               "exp": int(time.time()) + 900, **claims}
    return f"{seg({'alg': 'RS256'})}.{seg(payload)}.sig"


def as_local_desktop_backend(monkeypatch) -> None:
    """Every activity in this test is work for the local Desktop (``process_identity.serving_local_desktop``),
    threads included."""
    from contextvars import ContextVar
    from ocade_cli import process_identity
    monkeypatch.setattr(process_identity, "_SERVING_LOCAL_DESKTOP", ContextVar("serving_local_desktop_test", default=True))


def off_local_desktop(monkeypatch) -> None:
    """From here on the activity is not the local Desktop's: a CLI shell beside it, another client."""
    from contextvars import ContextVar
    from ocade_cli import process_identity
    monkeypatch.setattr(process_identity, "_SERVING_LOCAL_DESKTOP", ContextVar("serving_local_desktop_test", default=False))
