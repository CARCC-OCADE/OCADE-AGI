"""Config refusals, the installer plan, the kill-switch CLI, and the build dry run. Nothing is installed or built."""

import importlib.util
import json
from pathlib import Path

import pytest

from companion.config import CompanionConfig, load_config
from companion.errors import ConfigError
from companion.home import companion_dir
from companion.installer import engine_on_path, plan_install, run_install
from companion.__main__ import main

ROOT = Path(__file__).resolve().parents[1]


def test_an_unknown_config_key_is_refused(state_dir):
    with pytest.raises(ConfigError):
        CompanionConfig.from_mapping({"engine_port": 9999})


@pytest.mark.parametrize("raw", [
    {"relay_poll_seconds": True},
    {"engine_argv": []},
    {"capabilities": "chat.run"},
    {"website_url": 42},
])
def test_wrong_types_are_refused(raw):
    with pytest.raises(ConfigError):
        CompanionConfig.from_mapping(raw)


def test_the_supabase_backend_needs_its_project_keys():
    with pytest.raises(ConfigError):
        CompanionConfig(task_backend="supabase")


def test_a_missing_config_file_means_defaults_and_a_broken_one_is_an_error(state_dir):
    assert load_config(state_dir / "config.json") == CompanionConfig()
    state_dir.mkdir(parents=True, exist_ok=True)
    (state_dir / "config.json").write_text("[1, 2]", encoding="utf-8")
    with pytest.raises(ConfigError):
        load_config(state_dir / "config.json")


def test_no_command_is_auto_approved_unless_the_user_lists_it():
    assert CompanionConfig().auto_approve_commands == frozenset()
    config = CompanionConfig.from_mapping({"auto_approve_commands": ["  git status "]})
    assert config.auto_approve_commands == frozenset({"git status"})
    with pytest.raises(ConfigError):
        CompanionConfig.from_mapping({"auto_approve_commands": [""]})


def test_default_capabilities_are_the_chat_run_only():
    assert CompanionConfig().capabilities == frozenset({"chat.run"})


def test_the_companion_directory_is_under_the_isolated_home(state_dir):
    assert "ocade" in str(companion_dir())
    assert str(companion_dir()).startswith(str(state_dir))


def test_install_plan_for_posix_and_windows(tmp_path):
    posix = plan_install(platform="linux", repo_root=tmp_path, channel="stable")
    assert posix.argv[:2] == ("bash", str(tmp_path / "scripts" / "install.sh"))
    assert "--non-interactive" in posix.argv and "stable" in posix.argv

    windows = plan_install(platform="windows", repo_root=tmp_path, channel="main")
    assert windows.argv[0] == "powershell"
    assert "-NonInteractive" in windows.argv and "main" in windows.argv


def test_the_windows_install_plan_never_bypasses_execution_policy(tmp_path):
    windows = plan_install(platform="windows", repo_root=tmp_path, channel="stable")

    assert "-ExecutionPolicy" not in windows.argv
    assert not any("bypass" in part.lower() for part in windows.argv)


def test_a_failed_windows_install_points_at_the_execution_policy_section(tmp_path, capsys):
    plan = plan_install(platform="windows", repo_root=tmp_path)

    code = run_install(plan, runner=lambda argv: 1)

    out = capsys.readouterr().out
    assert code == 1
    assert "docs/companion/limitations.md" in out and "section 2" in out
    assert "bypass" not in out.lower()


def test_a_successful_windows_install_prints_no_policy_hint(tmp_path, capsys):
    plan = plan_install(platform="windows", repo_root=tmp_path)

    assert run_install(plan, runner=lambda argv: 0) == 0
    assert capsys.readouterr().out == ""


def test_a_failed_posix_install_prints_no_policy_hint(tmp_path, capsys):
    plan = plan_install(platform="linux", repo_root=tmp_path)

    assert run_install(plan, runner=lambda argv: 1) == 1
    assert "limitations.md" not in capsys.readouterr().out


def test_install_plan_refuses_an_unknown_channel(tmp_path):
    with pytest.raises(ValueError):
        plan_install(platform="linux", repo_root=tmp_path, channel="nightly")


def test_a_dry_install_prints_the_plan_and_runs_nothing(tmp_path, capsys):
    plan = plan_install(platform="linux", repo_root=tmp_path)
    calls: list = []

    code = run_install(plan, dry_run=True, runner=lambda argv: calls.append(argv) or 1)

    assert code == 0 and calls == []
    assert json.loads(capsys.readouterr().out)["argv"][0] == "bash"


def test_engine_presence_is_a_path_lookup():
    assert engine_on_path(which=lambda name: None) is False
    assert engine_on_path(which=lambda name: "/usr/bin/ocade") is True


def test_cli_install_dry_run_needs_no_home(tmp_path, monkeypatch, capsys):
    import companion.__main__ as cli

    (tmp_path / "scripts").mkdir()
    (tmp_path / "scripts" / "install.sh").write_text("#!/usr/bin/env bash\n", encoding="utf-8")
    monkeypatch.setattr(cli, "_repo_root", lambda: tmp_path)

    assert main(["install", "--dry-run"]) == 0
    assert json.loads(capsys.readouterr().out)["argv"]


def test_install_outside_a_checkout_is_a_clean_error(tmp_path, monkeypatch, capsys):
    import companion.__main__ as cli

    # A frozen build (or a copy) has no scripts/ above it: say so instead of raising an IndexError.
    monkeypatch.setattr(cli, "__file__", str(tmp_path / "a" / "b" / "c" / "d" / "x.py"))

    assert main(["install", "--dry-run"]) == 1
    assert "repository checkout" in capsys.readouterr().err


def test_cli_kill_switch_round_trip(state_dir, capsys):
    assert main(["kill-switch", "on"]) == 0
    assert (state_dir / "KILL_SWITCH").exists()
    assert main(["status"]) == 0
    assert "kill switch: on" in capsys.readouterr().out
    assert main(["kill-switch", "off"]) == 0
    assert not (state_dir / "KILL_SWITCH").exists()


def test_cli_pair_without_a_configured_project_fails_without_a_request(capsys):
    assert main(["pair", "123456"]) == 2
    assert "supabase_url" in capsys.readouterr().err


def test_build_dry_run_prints_the_pyinstaller_command(capsys):
    spec = importlib.util.spec_from_file_location("companion_build", ROOT / "build.py")
    build = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(build)

    cmd = build.build_command(root=ROOT, target="linux", python="python")

    assert cmd[:3] == ["python", "-m", "PyInstaller"]
    assert "--windowed" not in cmd
    assert build.build_command(root=ROOT, target="windows", python="python").count("--windowed") == 1
    assert build.main(["--dry-run"]) == 0
    assert "PyInstaller" in capsys.readouterr().out
