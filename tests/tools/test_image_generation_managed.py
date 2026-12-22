"""The managed image selection: model id → vendor gateway."""

import tools.image_generation_managed as managed
from plugins.image_gen.krea import KREA_MODEL_IDS
from tools.image_generation_catalog import FAL_MODELS


def test_every_fal_and_krea_model_resolves_to_its_own_gateway_and_the_rest_to_none():
    assert managed.managed_backend_for_model(None) == managed.FAL
    assert {managed.managed_backend_for_model(m) for m in FAL_MODELS} == {managed.FAL}
    assert {managed.managed_backend_for_model(m) for m in KREA_MODEL_IDS} == {managed.KREA}
    assert managed.managed_backend_for_model("vendor/unknown-model") == managed.UNSUPPORTED


def test_route_depends_on_the_stored_selection():
    krea = next(iter(KREA_MODEL_IDS))
    assert managed.managed_route("gateway", krea) == managed.KREA
    assert managed.managed_route(None, krea) == managed.KREA
    assert managed.managed_route("fal", krea) is None
    assert managed.managed_route("gateway", "vendor/unknown-model") == managed.UNSUPPORTED
    assert managed.managed_route(" ", "vendor/unknown-model") == managed.FAL
