"""Tests for the Nous-Hermes-3/4 non-agentic warning detector.

Prior to this check, the warning fired on any model whose name contained
``"ocade"`` anywhere (case-insensitive). That false-positived on unrelated
local Modelfiles such as ``ocade-brain:qwen3-14b-ctx16k`` — a tool-capable
Qwen3 wrapper that happens to live under the "ocade" tag namespace.

``is_carcc_ocade_non_agentic`` should only match the actual CARCC
Hermes-3 / Hermes-4 chat family.
"""

from __future__ import annotations

import pytest

from ocade_cli.model_switch import (
    _OCADE_MODEL_WARNING,
    _check_ocade_model_warning,
    is_carcc_ocade_non_agentic,
)


@pytest.mark.parametrize(
    "model_name",
    [
        "Carcc/Hermes-3-Llama-3.1-70B",
        "Carcc/Hermes-3-Llama-3.1-405B",
        "hermes-3",
        "Hermes-3",
        "hermes-4",
        "hermes-4-405b",
        "hermes_4_70b",
        "openrouter/hermes3:70b",
        "openrouter/carcc/hermes-4-405b",
        "Carcc/Hermes3",
        "hermes-3.1",
    ],
)
def test_matches_real_carcc_ocade_chat_models(model_name: str) -> None:
    assert is_carcc_ocade_non_agentic(model_name), (
        f"expected {model_name!r} to be flagged as CARCC Hermes 3/4"
    )
    assert _check_ocade_model_warning(model_name) == _OCADE_MODEL_WARNING


