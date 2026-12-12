"""install.sh names the exact install command for a missing git or curl, per distro (no sudo run).

``pkg_install_command <os-release> <privilege-prefix> <package>...`` is pure: it reads the os-release
file it is given and prints one command, or nothing when the distro family is not one the installer
knows. The fixtures are the os-release ``ID`` / ``ID_LIKE`` values the families ship with; the family
table is the one ``pm/libatomic.py`` uses for its own package-manager choice.
"""
from pathlib import Path
import shlex
import shutil
import subprocess

import pytest

pytestmark = pytest.mark.platforms("posix")
INSTALL_SH = Path(__file__).resolve().parents[3] / "scripts" / "install.sh"


def _os_release(tmp_path: Path, text: str) -> Path:
    path = tmp_path / "os-release"
    path.write_text(text, encoding="utf-8")
    return path


def _command(os_release: Path, *args: str) -> tuple[int, str]:
    script = f"source {shlex.quote(INSTALL_SH.as_posix())} --manifest\npkg_install_command \"$@\"\n"
    result = subprocess.run([shutil.which("bash"), "-c", script, "bash", str(os_release), *args],
                            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=30,
                            check=False)
    return result.returncode, result.stdout.rstrip("\n")


# os-release as the distro ships it (quoted where the file quotes it).
UBUNTU = 'NAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\nID_LIKE=debian\nPRETTY_NAME="Ubuntu 24.04 LTS"\n'
DEBIAN = 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nID=debian\n'
FEDORA = 'NAME="Fedora Linux"\nID=fedora\nVERSION_ID=41\nPLATFORM_ID="platform:f41"\n'
ROCKY = 'NAME="Rocky Linux"\nID="rocky"\nID_LIKE="rhel centos fedora"\n'
ARCH = 'NAME="Arch Linux"\nID=arch\nBUILD_ID=rolling\n'
MANJARO = 'NAME="Manjaro Linux"\nID=manjaro\nID_LIKE=arch\n'
TUMBLEWEED = 'NAME="openSUSE Tumbleweed"\nID="opensuse-tumbleweed"\nID_LIKE="opensuse suse"\n'
SLES = 'NAME="SLES"\nID="sles"\nID_LIKE="suse"\n'
ALPINE = 'NAME="Alpine Linux"\nID=alpine\nPRETTY_NAME="Alpine Linux v3.20"\n'
UNKNOWN = 'NAME="Gentoo"\nID=gentoo\n'


@pytest.mark.parametrize("os_release, expected", [
    pytest.param(DEBIAN, "sudo apt-get update && sudo apt-get install -y git", id="debian"),
    pytest.param(UBUNTU, "sudo apt-get update && sudo apt-get install -y git", id="ubuntu"),
    pytest.param(FEDORA, "sudo dnf install -y git", id="fedora"),
    pytest.param(ROCKY, "sudo dnf install -y git", id="rhel-clone"),
    pytest.param(ARCH, "sudo pacman -S --needed git", id="arch"),
    pytest.param(MANJARO, "sudo pacman -S --needed git", id="arch-derivative"),
    pytest.param(TUMBLEWEED, "sudo zypper install -y git", id="opensuse"),
    pytest.param(SLES, "sudo zypper install -y git", id="sles"),
    pytest.param(ALPINE, "sudo apk add git", id="alpine"),
])
def test_names_the_exact_command_for_each_family(tmp_path, os_release, expected):
    assert _command(_os_release(tmp_path, os_release), "sudo ", "git") == (0, expected)


def test_root_gets_the_command_without_sudo(tmp_path):
    assert _command(_os_release(tmp_path, FEDORA), "", "curl") == (0, "dnf install -y curl")


def test_names_the_requested_package_only(tmp_path):
    # A curl-minimal host must not be told to install curl just because git was the missing tool.
    code, out = _command(_os_release(tmp_path, ARCH), "sudo ", "curl")
    assert (code, out) == (0, "sudo pacman -S --needed curl")


@pytest.mark.parametrize("os_release", [UNKNOWN, ""], ids=["unknown-family", "empty-file"])
def test_unknown_distro_prints_nothing(tmp_path, os_release):
    code, out = _command(_os_release(tmp_path, os_release), "sudo ", "git")
    assert code != 0
    assert out == ""


def test_missing_os_release_prints_nothing(tmp_path):
    code, out = _command(tmp_path / "absent", "sudo ", "git")
    assert code != 0
    assert out == ""

