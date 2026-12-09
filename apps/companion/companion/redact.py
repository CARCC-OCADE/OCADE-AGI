"""Keeps registered secrets out of log records.

The companion never logs a token by design. This filter is the second line: any secret that was
registered (device token, engine key) is replaced in messages and in formatted tracebacks.
"""

import logging
import threading

_MIN_SECRET_LENGTH = 8
_lock = threading.Lock()
_secrets: set[str] = set()


def register_secret(value: str) -> None:
    """Remember a value that must never appear in a log record."""
    if len(value) >= _MIN_SECRET_LENGTH:
        with _lock:
            _secrets.add(value)


def redact(text: str) -> str:
    """Return ``text`` with every registered secret replaced by ``[redacted]``."""
    with _lock:
        known = tuple(_secrets)
    for secret in known:
        text = text.replace(secret, "[redacted]")
    return text


class RedactingFilter(logging.Filter):
    """Rewrites each record to its redacted, fully formatted text (traceback included)."""

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        if record.exc_info:
            message = f"{message}\n{logging.Formatter().formatException(record.exc_info)}"
        record.msg = redact(message)
        record.args = ()
        record.exc_info = None
        record.exc_text = None
        return True
