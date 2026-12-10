"""A legacy NOUS_* name written in the profile .env is read under its CARCC_* name (the Nous Portal rename)."""

import os

import pytest

from ocade_cli.env_loader import load_ocade_dotenv


@pytest.fixture
def home(tmp_path, monkeypatch):
    for name in ("NOUS_API_KEY", "CARCC_API_KEY"):
        # Record the absent state so monkeypatch removes whatever the loader writes.
        monkeypatch.setenv(name, "sentinel")
        monkeypatch.delenv(name)
    monkeypatch.setenv("OCADE_MULTIPLEX_PROFILES", "0")
    h = tmp_path / "ocade"
    h.mkdir()
    return h


def test_legacy_nous_api_key_in_dotenv_resolves_as_carcc_api_key(home):
    (home / ".env").write_text("NOUS_API_KEY=legacy-key\n", encoding="utf-8")

    load_ocade_dotenv(ocade_home=home, load_external_secrets=False)

    assert os.environ["CARCC_API_KEY"] == "legacy-key"


def test_user_set_carcc_name_wins_over_legacy_nous_name(home):
    (home / ".env").write_text("NOUS_API_KEY=legacy-key\nCARCC_API_KEY=new-key\n", encoding="utf-8")

    load_ocade_dotenv(ocade_home=home, load_external_secrets=False)

    assert os.environ["CARCC_API_KEY"] == "new-key"
