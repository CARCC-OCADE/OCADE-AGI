"""Where the companion may send credentials: Supabase over https only; the engine over https, or plain http
to a loopback address that the user has explicitly allowed in config."""

import httpx
import pytest

from companion.config import CompanionConfig
from companion.engine import EngineClient
from companion.errors import ConfigError
from companion.pairing import PairingClient
from companion.queue import SupabaseTaskQueue
from support import ENGINE_KEY


@pytest.mark.parametrize("url", ["http://project.test", "ftp://project.test", "https:///no-host"])
def test_the_supabase_url_must_be_https(url):
    with pytest.raises(ConfigError):
        CompanionConfig.from_mapping({"supabase_url": url, "publishable_key": "pk-test"})
    with pytest.raises(ConfigError):
        SupabaseTaskQueue(base_url=url, publishable_key="pk-test", device_token="token-0123456789",
                          http=httpx.Client())
    with pytest.raises(ConfigError):
        PairingClient(base_url=url, publishable_key="pk-test", http=httpx.Client(), device_name="d", platform="linux")


def test_an_https_supabase_url_is_accepted():
    config = CompanionConfig.from_mapping({"supabase_url": "https://project.test", "publishable_key": "pk-test"})
    assert config.supabase_url == "https://project.test"


@pytest.mark.parametrize("url", [
    "http://10.0.0.5:8642",
    "http://engine.example:8642",
    "http://127.0.0.1.evil.test:8642",
    "http://localhost.evil.test:8642",
])
def test_plain_http_is_refused_for_a_non_loopback_engine(url):
    with pytest.raises(ConfigError):
        EngineClient(base_url=url, api_key=ENGINE_KEY, http=httpx.Client())
    with pytest.raises(ConfigError):
        CompanionConfig.from_mapping({"engine_base_url": url, "allow_insecure_engine_http": True})


def test_a_user_set_plain_http_loopback_engine_needs_the_explicit_opt_in():
    with pytest.raises(ConfigError, match="allow_insecure_engine_http"):
        CompanionConfig.from_mapping({"engine_base_url": "http://127.0.0.1:9000"})

    config = CompanionConfig.from_mapping({"engine_base_url": "http://127.0.0.1:9000",
                                           "allow_insecure_engine_http": True})
    assert config.engine_base_url == "http://127.0.0.1:9000"


def test_the_engine_may_be_reached_over_https_without_any_opt_in():
    config = CompanionConfig.from_mapping({"engine_base_url": "https://engine.example"})
    assert config.engine_base_url == "https://engine.example"


def test_the_default_engine_is_the_loopback_engine_and_needs_no_opt_in():
    assert CompanionConfig().engine_base_url == "http://127.0.0.1:8642"
    EngineClient(base_url=CompanionConfig().engine_base_url, api_key=ENGINE_KEY, http=httpx.Client())
