"""A persisted legacy ``nous`` provider id resolves to ``carcc``, like normalize_provider."""

import pytest

from ocade_cli.auth import resolve_provider
from ocade_cli.providers import normalize_provider


@pytest.mark.parametrize("raw", ["nous", "NOUS", "  nous  "])
def test_resolve_provider_reads_legacy_nous_as_carcc(raw):
    assert normalize_provider(raw) == "carcc"
    assert resolve_provider(raw) == "carcc"
