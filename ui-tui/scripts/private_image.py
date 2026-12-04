"""Stage image bytes using native private-file permissions before writing content."""
import os
import sys
from pathlib import Path

ROOT = Path(os.environ.get("OCADE_PYTHON_SRC_ROOT") or Path(__file__).resolve().parents[2])
sys.path.insert(0, str(ROOT))

from ocade_platform.private_files import open_private_file
from pm.environments import activate_dependencies

MAX_IMAGE_BYTES = 20 * 1024 * 1024


def main(destination: Path) -> None:
    if sys.prefix == sys.base_prefix:
        activate_dependencies(ROOT)
    data = sys.stdin.buffer.read(MAX_IMAGE_BYTES + 1)
    if not data or len(data) > MAX_IMAGE_BYTES:
        raise ValueError("Image must contain between 1 byte and 20 MiB")
    fd = open_private_file(destination)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
    except BaseException:
        destination.unlink(missing_ok=True)
        raise


if __name__ == "__main__":
    main(Path(sys.argv[1]))
