"""Migration 56→57: the Nous Portal is renamed to CARCC, so a persisted provider id ``nous`` is stored as ``carcc``.

Contract: the exact legacy id ``nous`` (main model or a fallback entry) is rewritten once to
``carcc``; a lookalike id (``nous-portal``, a ``nousresearch`` model slug) is never touched; every
other provider, and an unset provider (the managed default), are left alone. Driven through
``migrate_config`` and ``load_config`` against a temp ``OCADE_HOME``.
"""

import os
from unittest.mock import patch

import pytest

import ocade_yaml as yaml


def _migrate(home, doc):
    from ocade_cli.config import load_config, migrate_config

    home.mkdir()
    (home / "config.yaml").write_text(yaml.safe_dump(doc), encoding="utf-8")
    with patch.dict(os.environ, {"OCADE_HOME": str(home)}):
        migrate_config(interactive=False, quiet=True)
        loaded = load_config()
    return loaded, yaml.safe_load((home / "config.yaml").read_text(encoding="utf-8"))


def test_legacy_nous_provider_is_stored_and_loaded_as_carcc(tmp_path):
    loaded, on_disk = _migrate(tmp_path / "legacy", {
        "_config_version": 56,
        "model": {"provider": "nous", "default": "some-model"},
        "fallback_providers": [{"provider": "NOUS", "model": "m2"}, {"provider": "openrouter", "model": "m3"}],
    })
    assert loaded["model"]["provider"] == "carcc"
    assert loaded["model"]["default"] == "some-model"
    assert [entry["provider"] for entry in loaded["fallback_providers"]] == ["carcc", "openrouter"]
    assert on_disk["model"]["provider"] == "carcc"
    assert on_disk["fallback_providers"][0]["provider"] == "carcc"
    assert on_disk["_config_version"] >= 57


def test_unversioned_legacy_config_is_migrated_too(tmp_path):
    loaded, _ = _migrate(tmp_path / "unversioned", {"model": {"provider": "nous"}})
    assert loaded["model"]["provider"] == "carcc"


def test_lookalike_ids_are_not_substring_renamed(tmp_path):
    doc = {
        "_config_version": 56,
        "model": {"provider": "nous-portal", "default": "nousresearch/hermes-3-405b",
                  "base_url": "https://inference-api.nousresearch.com/v1"},
        "fallback_providers": [{"provider": "nous-portal", "model": "nous/hermes"}],
    }
    loaded, on_disk = _migrate(tmp_path / "lookalike", doc)
    assert on_disk["model"] == doc["model"]
    assert on_disk["fallback_providers"] == doc["fallback_providers"]
    assert loaded["model"]["provider"] == "nous-portal"


@pytest.mark.parametrize("provider", ["auto", "openrouter", "anthropic"])
def test_other_providers_are_unchanged(tmp_path, provider):
    loaded, on_disk = _migrate(tmp_path / provider, {"_config_version": 56, "model": {"provider": provider}})
    assert loaded["model"]["provider"] == provider
    assert on_disk["model"]["provider"] == provider


def test_unset_provider_stays_the_managed_default(tmp_path):
    from ocade_cli.runtime_provider import resolve_requested_provider

    home = tmp_path / "default"
    _, on_disk = _migrate(home, {"_config_version": 56, "model": {"default": "x"}})
    assert "provider" not in on_disk["model"]
    with patch.dict(os.environ, {"OCADE_HOME": str(home)}):
        assert resolve_requested_provider() == "auto"
