"""The words OCADE has to know in every language: words.txt, shared with the Android app."""

from __future__ import annotations

import functools
import re
import unicodedata
from pathlib import Path


@functools.lru_cache(4096)
def plain(text: str) -> str:
    """One spelling for words that are written in several: no joiners or dots under letters, one sign for nasal vowels,
    one apostrophe, and digits of every script as 0 to 9."""
    spelled = re.sub("[\u200c\u200d\u093c\u09bc\u0a3c\u0abc]", "", unicodedata.normalize("NFD", text)).replace("\u0901", "\u0902").replace("\u2019", "'").lower()
    return re.sub(r"[^\x00-\x7f]", lambda m: str(unicodedata.decimal(m[0], m[0])), spelled)


def _word_list() -> tuple[dict[str, re.Pattern], dict[str, list[str]], frozenset[str]]:
    words: dict[str, list[str]] = {}
    stems: dict[str, list[str]] = {}
    languages = {"en"}
    for line in (Path(__file__).parent / "words.txt").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            kind, language, found = line.split(" ", 2)
            languages.add(language)
            start = "" if language in ("zh", "ja", "ko") else r"(?:^|[^\w\u0300-\u036f\u0900-\u0dff])"
            for word in found.split("|"):
                stem = plain(word.removesuffix("."))
                stems.setdefault(kind, []).append(stem)
                words.setdefault(kind, []).append(start + re.escape(stem) + (r"(?!\w)" if word.endswith(".") else ""))
    return {kind: re.compile("|".join(all_words)) for kind, all_words in words.items()}, stems, frozenset(languages)


# STEMS are the bare words: looking for them is a hundred times faster than the patterns, and most texts hold none.
WORDS, STEMS, LANGUAGES = _word_list()
