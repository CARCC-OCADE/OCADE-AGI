"""Tests never touch the real Companion settings folder."""

from __future__ import annotations

import pytest

from ocade_companion import client


@pytest.fixture(autouse=True)
def _settings(tmp_path_factory, monkeypatch):
    folder = tmp_path_factory.mktemp("settings")
    monkeypatch.setattr(client, "config_dir", lambda: folder)
    return folder
