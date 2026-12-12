"""Tests for ``remove_path_from_shell_configs`` — the uninstaller's shell-rc rewrite.

This rewrites files Ocade does not own (``~/.bashrc``, ``~/.zshrc``, ...) and
takes no backup of them, so the rewrite has to be atomic: a bare
``write_text()`` truncates the rc file before the new content lands, and the
caller wraps everything in ``except Exception: log_warn(...)``, so a partial
write is downgraded to a warning and the user's next login starts a bare shell.
"""
from __future__ import annotations

import os
import shlex
import shutil
import stat
import subprocess
import sys
from pathlib import Path

import pytest

from ocade_cli import uninstall


ZSHRC = (
    "export EDITOR=vim\n"
    "alias ll='ls -la'\n"
    "\n"
    "# OCADE\n"
    'export PATH="$HOME/.local/bin:$PATH"\n'
    "\n"
    "source ~/.work-profile\n"
)


@pytest.fixture
def fake_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Point both ``Path.home()`` and ``OCADE_HOME`` at a throwaway dir."""
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))
    monkeypatch.setenv("OCADE_HOME", str(home / ".ocade"))
    return home


class TestHappyPath:
    def test_ocade_path_block_is_removed(self, fake_home: Path):
        rc = fake_home / ".zshrc"
        rc.write_text(ZSHRC, encoding="utf-8")

        removed = uninstall.remove_path_from_shell_configs()

        assert removed == [rc]
        text = rc.read_text(encoding="utf-8")
        assert "# OCADE" not in text
        # The user's own lines are untouched.
        assert "export EDITOR=vim" in text
        assert "source ~/.work-profile" in text

    def test_untouched_rc_is_not_reported(self, fake_home: Path):
        rc = fake_home / ".zshrc"
        rc.write_text("export EDITOR=vim\n", encoding="utf-8")

        assert uninstall.remove_path_from_shell_configs() == []
        assert rc.read_text(encoding="utf-8") == "export EDITOR=vim\n"

    def test_all_shell_rc_candidates_are_swept(self, fake_home: Path):
        """Every rc name the shell-config resolver knows gets the PATH sweep.

        Guards the single resolver's coverage: an rc the resolver misses keeps
        a stale Ocade PATH entry after uninstall.
        """
        names = (".bashrc", ".bash_profile", ".profile", ".zshrc", ".zprofile")
        for name in names:
            (fake_home / name).write_text(ZSHRC, encoding="utf-8")

        removed = uninstall.remove_path_from_shell_configs()

        assert sorted(p.name for p in removed) == sorted(names)


INSTALL_SH = Path(__file__).resolve().parents[2] / "scripts" / "install.sh"


def _run_installer_wiring(home: Path, shell: str) -> None:
    """Run the real ``wire_shell_path`` from scripts/install.sh for ``shell``."""
    env = {k: v for k, v in os.environ.items() if k not in ("CI", "GITHUB_ACTIONS")}
    env.update(HOME=str(home), OCADE_HOME=str(home / "ocade"), SHELL=f"/usr/bin/{shell}",
               NO_COLOR="1", TERM="dumb", CI="true")
    script = f"source {shlex.quote(INSTALL_SH.as_posix())} --manifest\nwire_shell_path\n"
    result = subprocess.run([shutil.which("bash"), "-c", script], env=env, stdin=subprocess.DEVNULL,
                            capture_output=True, text=True, timeout=30, check=False)
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.platforms("posix")  # drives install.sh, which is a bash script
class TestInstallerWrittenLines:
    """The uninstaller must undo exactly what ``scripts/install.sh`` writes, byte for byte.

    The fixtures are the installer's own output: the rc files are written by the real
    ``wire_shell_path`` and swept by the real ``remove_path_from_shell_configs``.
    """

    @pytest.mark.parametrize("shell, rcs", [
        ("bash", (".bashrc", ".profile")),
        ("zsh", (".zshrc", ".zprofile")),
        ("fish", (".config/fish/config.fish",)),
    ])
    def test_install_then_uninstall_restores_each_rc_exactly(self, fake_home: Path, shell: str, rcs):
        user_text = "export EDITOR=vim\n\n\nalias ll='ls -la'\n"
        for name in rcs:
            rc = fake_home / name
            rc.parent.mkdir(parents=True, exist_ok=True)
            rc.write_text(user_text, encoding="utf-8")

        _run_installer_wiring(fake_home, shell)
        for name in rcs:
            assert "# OCADE command" in (fake_home / name).read_text(encoding="utf-8")

        removed = uninstall.remove_path_from_shell_configs()

        assert sorted(p.relative_to(fake_home).as_posix() for p in removed) == sorted(rcs)
        for name in rcs:
            assert (fake_home / name).read_text(encoding="utf-8") == user_text, name

    def test_user_lines_that_only_look_ocade_related_survive(self, fake_home: Path):
        user_text = (
            "export OCADE_PATH=/opt/ocade\n"
            'export PATH="$HOME/bin:$PATH"\n'
            'case ":$PATH:" in *":$HOME/bin:"*) ;; *) export PATH="$HOME/bin:$PATH" ;; esac\n'
            "# OCADE notes: keep this\n"
        )
        rc = fake_home / ".zshrc"
        rc.write_text(user_text, encoding="utf-8")

        uninstall.remove_path_from_shell_configs()

        assert rc.read_text(encoding="utf-8") == user_text


class TestCrashDurability:
    def test_shell_config_survives_an_interrupted_rewrite(self, fake_home: Path):
        """An interrupted rewrite must leave the rc file byte-identical.

        There is no backup of the user's shell rc anywhere in this code path,
        so a truncated write is unrecoverable.
        """
        rc = fake_home / ".zshrc"
        rc.write_text(ZSHRC, encoding="utf-8")
        original = rc.read_bytes()

        def boom(fd):
            raise OSError("simulated crash mid-write")

        # Scoped context so restoring os.fsync doesn't also undo the
        # Path.home()/OCADE_HOME patches the fake_home fixture installed.
        with pytest.MonkeyPatch.context() as mp:
            mp.setattr(os, "fsync", boom)
            removed = uninstall.remove_path_from_shell_configs()

        # The write failed, so the rc must not be reported as modified...
        assert removed == []
        # ...and it must still be exactly what the user had.
        assert rc.read_bytes() == original
        # The aborted write must not leave a temp file behind in $HOME.
        assert list(fake_home.glob("*.tmp")) == []

    @pytest.mark.require_symlinks
    def test_symlinked_shell_config_stays_a_symlink(self, fake_home: Path):
        """A dotfiles-repo ``~/.zshrc`` is a symlink; replacing it with a
        regular file silently detaches the user's dotfiles."""
        dotfiles = fake_home / "dotfiles"
        dotfiles.mkdir()
        real = dotfiles / "zshrc"
        real.write_text(ZSHRC, encoding="utf-8")
        rc = fake_home / ".zshrc"
        rc.symlink_to(real)

        removed = uninstall.remove_path_from_shell_configs()

        assert removed == [rc]
        assert rc.is_symlink(), "the symlink was replaced by a regular file"
        assert "# OCADE" not in real.read_text(encoding="utf-8")
        assert "export EDITOR=vim" in real.read_text(encoding="utf-8")

    @pytest.mark.platforms("posix")  # POSIX permission bits
    def test_existing_file_mode_is_preserved(self, fake_home: Path):
        """Shell rc files are normally 0644; uninstalling must not change that."""
        rc = fake_home / ".zshrc"
        rc.write_text(ZSHRC, encoding="utf-8")
        os.chmod(rc, 0o644)

        uninstall.remove_path_from_shell_configs()

        mode = stat.S_IMODE(rc.stat().st_mode)
        assert mode == 0o644, f"mode changed to {oct(mode)}"
