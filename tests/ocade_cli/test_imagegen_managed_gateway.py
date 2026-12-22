"""image_gen/video_gen provider persistence (managed FAL clobber).

The selectors once hardcoded the direct (non-managed) routing, so a managed pick was clobbered back to
direct and every generation went through the user's personal FAL_KEY instead of the tool gateway.

Contract (strict provider-string selection): a pick writes exactly ONE provider string per category,
``gateway`` for a managed pick and ``fal`` for the BYOK FAL row, and any legacy ``use_gateway`` key is
popped so the read-time shim (use_gateway: true reads as ``gateway``) cannot override the fresh pick.
The video twin (``_select_plugin_video_gen_provider``) shares the contract.
"""

from ocade_cli.tools_config import (
    _select_plugin_image_gen_provider,
    _select_plugin_video_gen_provider,
)


def _quiet(monkeypatch):
    import ocade_cli.tools_config_providers as tc

    monkeypatch.setattr(tc, "_print_success", lambda *a, **k: None)
    monkeypatch.setattr(tc, "_print_info", lambda *a, **k: None, raising=False)
    monkeypatch.setattr(tc, "_configure_imagegen_model_for_plugin", lambda *a, **k: None)
    monkeypatch.setattr(tc, "_configure_videogen_model_for_plugin", lambda *a, **k: None)


def test_image_gen_selector_preserves_managed_selection(monkeypatch):
    """Managed pick: the 'gateway' provider string must survive the selector."""
    _quiet(monkeypatch)
    config = {"image_gen": {"provider": "gateway"}}

    # The managed kwarg must NOT clobber the selection back onto the vendor name (direct-key routing).
    _select_plugin_image_gen_provider("fal", config, use_gateway=True)
    assert config["image_gen"]["provider"] == "gateway"
    assert "use_gateway" not in config["image_gen"]


def test_image_gen_selector_direct_key_pick_writes_vendor(monkeypatch):
    """Non-managed pick writes the vendor name and pops the legacy flag."""
    _quiet(monkeypatch)
    config = {"image_gen": {"use_gateway": True}}

    _select_plugin_image_gen_provider("fal", config)
    assert config["image_gen"]["provider"] == "fal"
    assert "use_gateway" not in config["image_gen"]


def test_image_and_video_selectors_share_the_selection_contract(monkeypatch):
    """The two selectors are twins: same kwarg, same persistence behavior."""
    _quiet(monkeypatch)

    for use_gateway, expected in ((True, "gateway"), (False, "fal")):
        config = {
            "image_gen": {"use_gateway": not use_gateway},
            "video_gen": {"use_gateway": not use_gateway},
        }
        _select_plugin_image_gen_provider("fal", config, use_gateway=use_gateway)
        _select_plugin_video_gen_provider("fal", config, use_gateway=use_gateway)
        assert config["image_gen"]["provider"] == expected
        assert config["video_gen"]["provider"] == expected
        assert "use_gateway" not in config["image_gen"]
        assert "use_gateway" not in config["video_gen"]


def _quiet_reconfigure(monkeypatch):
    """Silence prints + model pickers for _reconfigure_provider paths."""
    import ocade_cli.tools_config as tc
    from ocade_cli import tools_config_post_setup
    import ocade_cli.tools_config_providers as tcp

    monkeypatch.setattr(tcp, "_print_success", lambda *a, **k: None)
    monkeypatch.setattr(tcp, "_print_info", lambda *a, **k: None, raising=False)
    monkeypatch.setattr(tcp, "_print_warning", lambda *a, **k: None, raising=False)
    monkeypatch.setattr(tcp, "_configure_imagegen_model", lambda *a, **k: None)
    # _configure_provider resolves the post-setup hook lazily from tools_config.
    monkeypatch.setattr(tc, "_run_post_setup", lambda *a, **k: None, raising=False)
    monkeypatch.setattr(tools_config_post_setup, "_run_post_setup", lambda *a, **k: None, raising=False)


def test_reconfigure_direct_fal_row_writes_vendor_selection(monkeypatch):
    """Direct-key FAL reconfig writes the vendor name and pops any stale
    legacy use_gateway key so the read-time shim can't resurrect 'gateway'."""
    _quiet_reconfigure(monkeypatch)
    import ocade_cli.tools_config as tc

    direct_row = {
        "name": "FAL.ai",
        "env_vars": [],
        "imagegen_backend": "fal",
    }
    config = {"image_gen": {"use_gateway": True}}

    tc._reconfigure_provider(direct_row, config)

    assert config["image_gen"]["provider"] == "fal"
    assert "use_gateway" not in config["image_gen"]
