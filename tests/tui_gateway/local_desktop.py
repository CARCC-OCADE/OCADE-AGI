"""Make a whole test run as work for the local Desktop."""

from __future__ import annotations

from contextvars import ContextVar


def as_local_desktop_backend(monkeypatch) -> None:
    """Every activity in this test is work for the local Desktop (``process_identity.serving_local_desktop``),
    threads included."""
    from ocade_cli import process_identity
    monkeypatch.setattr(process_identity, "_SERVING_LOCAL_DESKTOP", ContextVar("serving_local_desktop_test", default=True))
