"""Passwords, one-time codes and card numbers never reach the model, the logs or a receipt.

`mask` replaces them in any text that leaves this computer; `find` says which kinds a text holds, so an action
that would type one is refused and handed to the person instead."""

from __future__ import annotations

import re

from .words import STEMS, WORDS, plain

_CARD = re.compile(r"(?<![\w-])(?:\d[ -]?){12,18}\d(?![\w-])")
_CVV = re.compile(r"\b(cvv2?|cvc2?|security code|card verification)\b(\W{0,12}?)(\d{3,4})\b", re.IGNORECASE)
_OTP_WORD = (r"(?:otp|one[- ]?time (?:pass(?:word|code)?|code|pin)|verification code|security code|login code|sign[- ]?in code|"
             r"confirmation code|2fa|two[- ]factor|passcode|auth(?:entication)? code|ओटीपी|सत्यापन कोड)")
_OTP_AFTER = re.compile(rf"({_OTP_WORD}[^\d\n]{{0,40}}?)((?:\d[ -]?){{3,7}}\d)(?!\d)", re.IGNORECASE)
_OTP_BEFORE = re.compile(rf"(?<!\d)((?:\d[ -]?){{3,7}}\d)(\b[^\d\n]{{0,30}}?{_OTP_WORD})", re.IGNORECASE)
_PASSWORD = re.compile(r"""((?:\b|_)(?:pass(?:word|wd|phrase|code)?|pwd|pin|secret|api[_ -]?key|access[_ -]?token|auth[_ -]?token|client[_ -]?secret|पासवर्ड)["']?\s*(?:is\s+|[:=]\s*))(["']?)(?!\[hidden)([^\s"',;]{4,})""", re.IGNORECASE)
_TOKENS = re.compile(r"\b(?:sk-[\w-]{16,}|sk_live_\w{10,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|"
                     r"AIza[\w-]{30,}|ocd_[\w-]{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,})")
_KEY = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.DOTALL)
SECRET_FIELD = re.compile(r"pass(word|code|phrase)|\bpwd\b|\bpin\b|\botp\b|one[- ]?time|verification code|security code|\bcv[vc]2?\b|"
                          r"card (number|no)|credit card|debit card|cardnumber|cc-(number|csc)|2fa|authenticator|पासवर्ड|ओटीपी|कार्ड नंबर", re.IGNORECASE)


# The same in the other languages (words.txt), matched on the plain spelling of the text.
_CODE, _SECRET = WORDS["code"].pattern, WORDS["secret"].pattern
_IN_WORDS = (
    ("code", re.compile(rf"(?:{_CODE})[^\d\n]{{0,40}}?((?:\d[ -]?){{3,7}}\d)(?!\d)"), "[hidden one-time code]"),
    ("code", re.compile(rf"(?<!\d)((?:\d[ -]?){{3,7}}\d)(?=[^\d\n]{{0,30}}?(?:{_CODE}))"), "[hidden one-time code]"),
    # "Passwort: x", or "Passwort ist x1" when the value has a digit: "Passwort ist falsch" stays.
    ("secret", re.compile(rf"(?:{_SECRET})[^\s:=\uff1a\d]{{0,8}}\s*(?:[:=\uff1a]\s*|(?:\b(?:es|est|ist|e\u0301|e\u0300|adalah|هو|هي|है|आहे)\s+|[是为為はは]\s*)(?=\S*\d))(?!\[hidden)([^\s\"',;]{{4,}})"), "[hidden password]"),
)


def _in_words(text: str) -> str:
    for kind, pattern, hidden in _IN_WORDS:
        if text.isascii():
            spelled, at = text.lower(), range(len(text))
        else:  # each letter of the plain spelling, and where it stands in the text
            pairs = [(c, i) for i, ch in enumerate(text) for c in plain(ch)]
            spelled, at = "".join(c for c, _ in pairs), [i for _, i in pairs]
        if not any(stem in spelled for stem in STEMS[kind]):
            continue
        for match in reversed(list(pattern.finditer(spelled))):
            text = text[:at[match.start(1)]] + hidden + text[at[match.end(1) - 1] + 1:]
    return text


def _luhn(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        n = int(ch) * (2 if i % 2 else 1)
        total += n - 9 if n > 9 else n
    return total % 10 == 0


def _card(match: re.Match) -> str:
    digits = re.sub(r"\D", "", match[0])
    # 13 to 19 digits that pass the card check and start like a card (3 to 6, or 2 for Mastercard); a phone number does not.
    return "[hidden card number]" if 13 <= len(digits) <= 19 and digits[0] in "23456" and _luhn(digits) else match[0]


def mask(text: str) -> str:
    text = _KEY.sub("[hidden private key]", str(text))
    text = _TOKENS.sub("[hidden access key]", text)
    text = _CARD.sub(_card, text)
    text = _CVV.sub(r"\1\2[hidden security code]", text)
    text = _OTP_AFTER.sub(r"\1[hidden one-time code]", text)
    text = _OTP_BEFORE.sub(r"[hidden one-time code]\2", text)
    return _in_words(_PASSWORD.sub(r"\1[hidden password]", text))


def mask_all(value):
    """`mask` through nested lists and dictionaries, so arguments keep their shape."""
    if isinstance(value, str):
        return mask(value)
    if isinstance(value, dict):
        return {k: mask_all(v) for k, v in value.items()}
    return [mask_all(v) for v in value] if isinstance(value, (list, tuple)) else value


def holds_secret(text: str) -> bool:
    return mask(text) != str(text)


def is_secret_field(label: str) -> bool:
    spelled = plain(label or "")
    return bool(SECRET_FIELD.search(label or "")) or any(WORDS[kind].search(spelled) for kind in ("code", "secret", "card"))
