"""NVIDIA API keys (``nvapi-`` prefix) are masked wherever they appear in text."""

from agent.redact import redact_sensitive_text

NVIDIA_KEY = "nvapi-Ab3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xYz"


def test_bare_nvidia_key_in_prose_is_redacted():
    text = f"Request failed with key {NVIDIA_KEY} (401)"
    result = redact_sensitive_text(text)
    assert NVIDIA_KEY not in result
    assert "E5fG7hJ9kL1m" not in result


def test_nvidia_key_in_json_value_is_redacted():
    text = f'{{"query": "{NVIDIA_KEY}"}}'
    result = redact_sensitive_text(text)
    assert NVIDIA_KEY not in result


def test_nvapi_prefixed_package_names_are_not_keys():
    # Hyphenated package/file names that start with nvapi- are not credentials.
    for text in ("pip install nvapi-python-bindings", "nvapi-config-file"):
        assert redact_sensitive_text(text) == text
