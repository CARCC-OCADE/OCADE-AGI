"""Tests never touch the real Companion settings folder."""

from __future__ import annotations

import threading
import time

import pytest

from ocade_companion import client, screen, stop

screen.real_pixels()  # as the app does when it starts: Windows takes this once, before anything else asks for another scale

_over = threading.Event()  # set when a test ends, so its hanging calls end too


@pytest.fixture(autouse=True)
def _settings(tmp_path_factory, monkeypatch):
    folder = tmp_path_factory.mktemp("settings")
    monkeypatch.setattr(client, "config_dir", lambda: folder)
    monkeypatch.setattr(client, "API", "http://127.0.0.1:9")  # nothing listens there: a test never reaches the live server
    _over.clear()
    stop.bind("")  # a test's task ends with it, stopped or not
    stop._bound.clear()
    stop._cancelled.clear()
    yield folder
    _over.set()


def until(ready, seconds=5.0):
    """Waits for the thing a test needs, instead of a guess at how long it takes."""
    tick, end = threading.Event(), time.monotonic() + seconds
    while not ready():
        assert time.monotonic() < end, "it never happened"
        tick.wait(0.005)


def hang(*_args, **_kwargs):
    """A call that never answers while the test runs."""
    _over.wait(30)
