"""Persisted state keyed by the Nous Portal's old name ``nous`` keeps loading after the CARCC rename.

Covers the four places the old name is stored: the provider id a caller passes in, the
``config.yaml`` provider values and ``nous:`` section, the ``auth.json`` provider entries, the
shared ``nous_auth.json`` token store, and the ``NOUS_*`` environment names. Each test feeds the
legacy form and checks what the runtime reads back.
"""

import json
import logging

import pytest
import ocade_yaml as yaml

from ocade_cli import providers


@pytest.fixture(autouse=True)
def _fresh_legacy_warning():
    providers._warn_legacy_nous_provider.cache_clear()
    yield
    providers._warn_legacy_nous_provider.cache_clear()


def test_legacy_nous_provider_id_reads_as_carcc(caplog):
    caplog.set_level(logging.WARNING, logger="ocade_cli.providers")
    for _ in range(3):
        assert providers.normalize_provider("nous") == "carcc"
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(warnings) == 1
    assert "carcc" in warnings[0].getMessage()


def test_config_migration_renames_nous_section_and_provider(tmp_path, monkeypatch):
    from ocade_cli.config import DEFAULT_CONFIG, migrate_config

    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    config_path = tmp_path / "config.yaml"
    config_path.write_text(yaml.safe_dump({
        "_config_version": DEFAULT_CONFIG["_config_version"] - 1,
        "model": {"provider": "nous", "default": "welcome"},
        "nous": {"anthropic_wire": "native"},  # not the default, so the writer keeps the section
        "providers": {"nous": {"base_url": "https://example.invalid/v1"}},
        "fallback_providers": [{"provider": "nous", "model": "welcome"}],
    }), encoding="utf-8")

    migrate_config(interactive=False, quiet=True)

    migrated = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    assert migrated["model"]["provider"] == "carcc"
    assert migrated["fallback_providers"][0]["provider"] == "carcc"
    assert "nous" not in migrated
    assert migrated["carcc"] == {"anthropic_wire": "native"}
    assert migrated["providers"] == {"carcc": {"base_url": "https://example.invalid/v1"}}
    assert migrated["_config_version"] == DEFAULT_CONFIG["_config_version"]


def test_config_migration_moves_managed_tool_selections_to_carcc(tmp_path, monkeypatch):
    """A managed ``ocade tools`` row was persisted as the value ``nous``; after the rename it must
    still select the managed Portal row, not resolve to nothing."""
    from ocade_cli.config import DEFAULT_CONFIG, migrate_config
    from tools.tool_backend_helpers import CARCC_MANAGED_PROVIDER, read_selection

    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    config_path = tmp_path / "config.yaml"
    config_path.write_text(yaml.safe_dump({
        "_config_version": DEFAULT_CONFIG["_config_version"] - 1,
        "web": {"backend": "nous", "search_backend": "NOUS", "extract_backend": "exa"},
        "browser": {"cloud_provider": "nous"},
        "image_gen": {"provider": "nous"},
        "tts": {"provider": "nous"},
        "stt": {"backend": "nous"},
        "video_gen": {"provider": "openai"},
    }), encoding="utf-8")

    migrate_config(interactive=False, quiet=True)

    migrated = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    assert migrated["web"] == {"backend": "carcc", "search_backend": "carcc", "extract_backend": "exa"}
    assert migrated["browser"] == {"cloud_provider": "carcc"}
    assert migrated["image_gen"] == {"provider": "carcc"}
    assert migrated["tts"] == {"provider": "carcc"}
    assert migrated["stt"] == {"backend": "carcc"}
    assert migrated["video_gen"] == {"provider": "openai"}
    assert read_selection("web") == CARCC_MANAGED_PROVIDER  # the runtime read sees the managed row
    assert read_selection("browser") == CARCC_MANAGED_PROVIDER


def test_auth_store_moves_nous_entries_to_carcc(tmp_path):
    from ocade_cli.auth import _load_auth_store

    auth_file = tmp_path / "auth.json"
    auth_file.write_text(json.dumps({
        "version": 1,
        "active_provider": "nous",
        "providers": {"nous": {"access_token": "a", "refresh_token": "r"}},
        "credential_pool": {"nous": []},
    }), encoding="utf-8")

    store = _load_auth_store(auth_file)

    assert store["active_provider"] == "carcc"
    assert store["providers"]["carcc"] == {"access_token": "a", "refresh_token": "r"}
    assert "nous" not in store["providers"]
    assert store["credential_pool"] == {"carcc": []}


def test_legacy_shared_nous_auth_store_is_read_as_carcc_token_store(tmp_path, monkeypatch):
    from ocade_cli.auth_carcc import _read_shared_carcc_state

    monkeypatch.setenv("OCADE_SHARED_AUTH_DIR", str(tmp_path))
    (tmp_path / "nous_auth.json").write_text(json.dumps({
        "_schema": 1, "access_token": "a", "refresh_token": "r"}), encoding="utf-8")

    state = _read_shared_carcc_state()

    assert state is not None and state["refresh_token"] == "r"


def test_legacy_shared_nous_auth_store_unreadable_does_not_crash(tmp_path, monkeypatch):
    from ocade_cli.auth_carcc import _read_shared_carcc_state

    monkeypatch.setenv("OCADE_SHARED_AUTH_DIR", str(tmp_path))
    (tmp_path / "nous_auth.json").write_text("{not json", encoding="utf-8")

    assert _read_shared_carcc_state() is None


def test_legacy_nous_env_names_are_mirrored_to_carcc_names():
    from ocade_cli.env_loader import mirror_legacy_carcc_env

    environ = {"NOUS_API_KEY": "legacy-key", "OCADE_NOUS_TIMEOUT_SECONDS": "30",
               "SYNCHRONOUS_MODE": "1", "PYTHONNOUSERSITE": "1"}
    mirror_legacy_carcc_env(environ)

    assert environ["CARCC_API_KEY"] == "legacy-key"
    assert environ["OCADE_CARCC_TIMEOUT_SECONDS"] == "30"
    assert not any(k.startswith("CARCC_") and k != "CARCC_API_KEY" for k in environ)
