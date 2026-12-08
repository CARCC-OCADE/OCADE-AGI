"""A redaction failure must not send the original record to logging's error stream."""
import io
import logging

import pytest

from agent import redact


@pytest.mark.parametrize("stage", ["redact_sensitive_text", "redact_log_urls"])
def test_formatter_failure_never_emits_private_message(stage, monkeypatch, capsys):
    private = "synthetic-private-message"

    def fail(_text):
        raise RuntimeError(private)

    monkeypatch.setattr(redact, stage, fail)
    monkeypatch.setattr(logging, "raiseExceptions", True)
    output = io.StringIO()
    handler = logging.StreamHandler(output)
    handler.setFormatter(redact.RedactingFormatter("%(message)s"))
    record = logging.LogRecord("ocade.redaction.failure", logging.WARNING, __file__, 1,
                               "payload=%s", (private,), None)
    handler.handle(record)

    captured = capsys.readouterr()
    assert private not in output.getvalue() + captured.err
    assert "omitted" in output.getvalue().lower()
    assert not captured.err
    assert record.msg == "payload=%s" and record.args == (private,)
