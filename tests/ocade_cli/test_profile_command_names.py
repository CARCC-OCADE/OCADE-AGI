"""Profile commands must contain exactly one validated profile identifier."""

from pathlib import Path

import pytest
from fastapi import HTTPException

from ocade_cli import profiles
from ocade_cli.web_routers.profiles import _profile_setup_command


@pytest.mark.parametrize("validate", [profiles.validate_profile_name, profiles.validate_alias_name])
def test_raw_command_names_reject_a_trailing_line_feed(validate):
    with pytest.raises(ValueError):
        validate("demo\n")


def test_setup_command_rejects_raw_suffix_before_resolving_a_live_profile(tmp_path, monkeypatch):
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    home = tmp_path / ".ocade"
    monkeypatch.setenv("OCADE_HOME", str(home))
    profile = home / "profiles" / "demo"
    profile.mkdir(parents=True)
    (profile / "config.yaml").write_text("{}\n", encoding="utf-8")

    assert _profile_setup_command("demo") == "demo setup"
    with pytest.raises(HTTPException) as rejected:
        _profile_setup_command("demo\n")
    assert rejected.value.status_code == 400
