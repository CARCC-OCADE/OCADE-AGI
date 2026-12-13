"""The promoted-release reader must fetch from the same owned asset host the network policy allows."""
from urllib.parse import urlsplit

from ocade_cli import source_releases
from pm.network import _R2_HOSTS


def test_public_base_is_the_owned_release_host():
    assert urlsplit(source_releases._PUBLIC_BASE).hostname in _R2_HOSTS
