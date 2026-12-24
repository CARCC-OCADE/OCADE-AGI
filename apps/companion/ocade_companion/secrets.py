"""Passwords, one-time codes and card numbers never reach the model, the logs or a receipt.

`mask` replaces them in any text that leaves this computer; `find` says which kinds a text holds, so an action
that would type one is refused and handed to the person instead."""

from __future__ import annotations

import re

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
    return _PASSWORD.sub(r"\1[hidden password]", text)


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
    return bool(SECRET_FIELD.search(label or ""))
