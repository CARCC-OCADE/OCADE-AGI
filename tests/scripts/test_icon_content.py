"""Generated icon updates distinguish rendered content from platform compression."""
from __future__ import annotations

import io
import os
import struct
from pathlib import Path

from PIL import Image
import pytest

from scripts import generate_icons as icons

ROOT = Path(__file__).resolve().parents[2]


def _encoded(image: Image.Image, *, level: int) -> bytes:
    output = io.BytesIO()
    image.save(output, "PNG", compress_level=level)
    return output.getvalue()


def _ico(png: bytes) -> bytes:
    return struct.pack("<HHHBBBBHHII", 0, 1, 1, 16, 16, 0, 0, 1, 32, len(png), 22) + png


def _icns(png: bytes) -> bytes:
    entry = struct.pack(">4sI", b"icp4", len(png) + 8)
    table = struct.pack(">4sI", b"TOC ", 16) + entry
    return struct.pack(">4sI", b"icns", 8 + len(table) + len(entry) + len(png)) + table + entry + png


@pytest.mark.parametrize("wrap", [bytes, _ico, _icns], ids=["png", "ico", "icns"])
def test_content_identity_rejects_changed_pixels_and_invalid_trailing_data(wrap):
    image = Image.new("RGBA", (16, 16), (12, 34, 56, 78))
    first = wrap(_encoded(image, level=0))
    second = wrap(_encoded(image, level=9))
    assert first != second
    assert icons._same_icon_content(first, second)
    image.putpixel((7, 7), (255, 0, 255, 255))
    assert not icons._same_icon_content(first, wrap(_encoded(image, level=9)))
    assert not icons._same_icon_content(first + b"unaccounted bytes", second)


def test_generation_keeps_equivalent_existing_compression(monkeypatch, tmp_path):
    relative = "apps/desktop/assets/icon.png"
    monkeypatch.setattr(icons, "TARGETS", [(relative, "png", 16)])
    art, _ = icons.build_art(ROOT)
    generated = icons.target_bytes(art, "png", 16)
    alternate = _encoded(Image.open(io.BytesIO(generated)), level=0)
    assert alternate != generated, "fixture must use a different compressed representation"
    target = tmp_path / relative
    target.parent.mkdir(parents=True)
    target.write_bytes(alternate)
    os.utime(target, ns=(1_234_567_890_000_000_000, 1_234_567_890_000_000_000))
    before = target.stat().st_mtime_ns

    assert icons.cmd_write(ROOT, tmp_path) == 0
    assert target.read_bytes() == alternate
    assert target.stat().st_mtime_ns == before


def test_generation_replaces_changed_pixels(monkeypatch, tmp_path):
    relative = "apps/desktop/assets/icon.png"
    monkeypatch.setattr(icons, "TARGETS", [(relative, "png", 16)])
    art, _ = icons.build_art(ROOT)
    expected = icons.target_bytes(art, "png", 16)
    changed = Image.open(io.BytesIO(expected)).convert("RGBA")
    changed.putpixel((0, 0), (255, 0, 255, 255))
    target = tmp_path / relative
    target.parent.mkdir(parents=True)
    target.write_bytes(_encoded(changed, level=0))

    assert icons.cmd_write(ROOT, tmp_path) == 0
    assert target.read_bytes() == expected
