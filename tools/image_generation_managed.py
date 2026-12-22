"""Image generation through the self-hosted tool gateway: which vendor gateway serves a model.

Two vendor gateways sit behind the single stored selection ``image_gen.provider: gateway``; the
stored ``image_gen.model`` decides which one serves a request:

* ``fal``  — the FAL gateway, every id in the in-tree ``FAL_MODELS`` catalog;
* ``krea`` — the Krea gateway, the ``plugins/image_gen/krea`` model ids.

Any other id is ``unsupported``: no gateway serves it, and it must not fall back to a FAL default.
"""

from __future__ import annotations

from typing import Any, Optional

from tools.tool_backend_helpers import MANAGED_PROVIDER

FAL, KREA, UNSUPPORTED = "fal", "krea", "unsupported"


def managed_backend_for_model(model_id: Optional[str]) -> str:
    """Gateway that serves ``model_id`` under the managed selection (unset → FAL default)."""
    from plugins.image_gen.krea import KREA_MODEL_IDS
    from tools.image_generation_catalog import FAL_MODELS

    candidate = model_id.strip() if isinstance(model_id, str) else ""
    if not candidate or candidate in FAL_MODELS:
        return FAL
    if candidate in KREA_MODEL_IDS:
        return KREA
    return UNSUPPORTED


def managed_route(provider: Any, model_id: Any) -> Optional[str]:
    """Gateway a request is dispatched to for the stored ``image_gen.provider`` / ``image_gen.model``
    (raw config values; blank or non-string reads as unset).

    ``None`` when a direct/BYO provider owns the request. An unknown id is ``UNSUPPORTED`` only under
    an explicit ``gateway`` pick; with the provider unset it stays on the in-tree FAL path."""
    provider, model_id = (v.strip() if isinstance(v, str) and v.strip() else None for v in (provider, model_id))
    if provider is not None and provider != MANAGED_PROVIDER:
        return None
    backend = managed_backend_for_model(model_id)
    if backend == UNSUPPORTED and provider != MANAGED_PROVIDER:
        return FAL
    return backend
