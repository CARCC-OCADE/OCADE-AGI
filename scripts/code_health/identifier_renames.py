"""Identifier renames the ratchet reads as one word, so a renamed unit keeps the debt it renamed.

``gitio.module_moves`` maps a moved module back to its base name. A rename also changes words
inside a unit name (``_nous_token`` -> ``_carcc_token``), a line (``OCADE_NOUS_TTL`` ->
``OCADE_CARCC_TTL``) or a class name (``NousPortalAdapter``), and then no base unit or base line
matches the head one. Each pair below is (base word, head word). ``as_base`` reads both spellings
as the base's, lower-cased, so a renamed unit is matched to its base unit and a renamed line to
its base line; ``head_spelling`` gives the head spelling of a base env var name, so a renamed env
var is the same variable rather than a new one. A word matches only as a whole segment:
``nousresearch`` is not ``nous``.
"""

from __future__ import annotations

import re

RENAMED_WORDS: tuple[tuple[str, str], ...] = (("nous", "carcc"), ("hermes", "ocade"))


def _forms(word: str) -> tuple[str, str, str]:
    return word.lower(), word.capitalize(), word.upper()


def _segment(forms: list[str]) -> re.Pattern[str]:
    alternatives = "|".join(re.escape(form) for form in sorted(forms, key=len, reverse=True))
    return re.compile(r"(?<![a-z0-9])(" + alternatives + r")(?![a-z0-9])")


_BASE_OF: dict[str, str] = {}
_HEAD_OF: dict[str, str] = {}
for _base, _head in RENAMED_WORDS:
    for _b, _h in zip(_forms(_base), _forms(_head), strict=True):
        _BASE_OF[_b] = _base
        _BASE_OF[_h] = _base
        _HEAD_OF[_b] = _h
_ANY_SPELLING = _segment(list(_BASE_OF))
_BASE_SPELLING = _segment(list(_HEAD_OF))


def as_base(text: str) -> str:
    """``text`` with every renamed word in the base's lower-case spelling."""
    return _ANY_SPELLING.sub(lambda m: _BASE_OF[m.group(1)], text)


def head_spelling(text: str) -> str:
    """``text`` with every base word in the head's spelling (the case of each occurrence kept)."""
    return _BASE_SPELLING.sub(lambda m: _HEAD_OF[m.group(1)], text)
