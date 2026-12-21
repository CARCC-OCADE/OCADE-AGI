"""Pet generation picks a reference-capable image route the same way the image tool does."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from agent import image_gen_registry
from agent.image_gen_provider import ImageGenProvider
from agent.pet.generate import imagegen


class RecordingProvider(ImageGenProvider):
    def __init__(self, name: str, image: Path):
        self._name = name
        self.image = image
        self.available = True
        self.calls = []

    @property
    def name(self):
        return self._name

    def is_available(self):
        return self.available

    def generate(self, prompt, aspect_ratio="square", **kwargs):
        self.calls.append(kwargs)
        return {"success": True, "image": str(self.image)}


def _write_config(home: Path, text: str) -> None:
    (home / "config.yaml").write_text(text, encoding="utf-8")


@pytest.fixture
def providers(tmp_path, monkeypatch):
    monkeypatch.setenv("OCADE_HOME", str(tmp_path))
    monkeypatch.delenv("OCADE_PET_IMAGE_PROVIDER", raising=False)
    _write_config(tmp_path, "image_gen:\n  provider: krea\n  model: krea-3\n")
    output = tmp_path / "generated.png"
    Image.new("RGBA", (8, 8), "blue").save(output)
    monkeypatch.setattr(imagegen, "_discover", lambda: None)
    image_gen_registry._registry.reset_for_tests()
    recorders = {name: RecordingProvider(name, output) for name in ("openai", "openrouter", "krea")}
    for provider in recorders.values():
        image_gen_registry._registry.register(provider)
    yield SimpleNamespace(home=tmp_path, output=output, **recorders)
    image_gen_registry._registry.reset_for_tests()






@pytest.mark.parametrize(
    ("config", "prefer", "expected"),
    [
        # Another backend picked while the stored model is a Krea id: the pick wins.
        ("image_gen:\n  provider: krea\n  model: krea-3\n", "openrouter", "openrouter"),
        ("image_gen:\n  provider: krea\n  model: krea-3\n", "openai", "openai"),
        ("image_gen:\n  provider: krea\n  model: krea-3\n", "krea", "krea"),
        # No pick: the active reference-capable backend, else the first one available.
        ("image_gen:\n  provider: openrouter\n", None, "openrouter"),
        ("image_gen:\n  provider: fal\n  model: fal-ai/flux-2/klein/9b\n", None, "openai"),
        # A key with no value, or a non-mapping value, must not crash the resolver.
        ("image_gen:\n", None, "openai"),
        ("image_gen: openrouter\n", None, "openai"),
    ],
)
def test_other_choices_keep_their_own_model_resolution(providers, config, prefer, expected):
    _write_config(providers.home, config)
    expected = getattr(providers, expected)
    sprite = imagegen.resolve_provider(prefer=prefer)
    assert sprite.provider is expected
    imagegen.generate("a pet", provider=sprite)
    assert "model" not in expected.calls[0]
