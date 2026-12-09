"""The log and the local task file hold task prompts and output, so they are created 0600 whatever the umask.
POSIX only: Windows does not use these mode bits."""

import logging
import os
import stat
from collections.abc import Iterator
from pathlib import Path

import pytest

from companion.queue import LocalFileTaskQueue

pytestmark = pytest.mark.skipif(os.name == "nt", reason="POSIX mode bits")


def _mode(path: Path) -> int:
    return stat.S_IMODE(path.stat().st_mode)


@pytest.fixture
def permissive_umask() -> Iterator[None]:
    previous = os.umask(0o022)
    try:
        yield
    finally:
        os.umask(previous)


def test_the_log_file_is_created_private_and_an_existing_one_is_tightened(state_dir, permissive_umask):
    from companion import __main__ as cli

    root = logging.getLogger()
    before = list(root.handlers)
    log_path = state_dir / cli.LOG_FILE
    state_dir.mkdir(parents=True, exist_ok=True)
    log_path.write_text("older run\n", encoding="utf-8")
    os.chmod(log_path, 0o644)
    try:
        cli._configure_logging(state_dir)
        tightened = _mode(log_path)
        fresh = state_dir / "fresh" / cli.LOG_FILE
        cli._configure_logging(fresh.parent)
        created = _mode(fresh)
    finally:
        for handler in root.handlers[:]:
            if handler not in before:
                root.removeHandler(handler)
                handler.close()

    assert tightened == 0o600
    assert created == 0o600


def test_the_local_task_file_is_written_private(state_dir, permissive_umask):
    path = state_dir / "tasks.json"
    queue = LocalFileTaskQueue(path)

    queue.add_task("t1", "chat.run", "a prompt the user does not want others to read")
    queue.add_task("t2", "chat.run", "another prompt")

    assert _mode(path) == 0o600
    assert not (state_dir / "tasks.json.tmp").exists()
