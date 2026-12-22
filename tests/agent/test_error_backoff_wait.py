"""How the turn loop announces a long provider-directed wait between retries."""

from __future__ import annotations

from types import SimpleNamespace


class _RateLimited(Exception):
    def __init__(self, retry_after: int):
        body = {"error": {"message": "Rate limit exceeded", "retry_after": retry_after}}
        super().__init__(f"Error code: 429 - {body}")
        self.status_code, self.body = 429, body


def test_a_long_retry_after_stays_buffered_and_names_the_failed_attempt():
    """A 300 s Retry-After: the status line is buffered (replayed only if every retry fails) and
    the live wait line names the attempt that just failed."""
    from agent.turn_recovery import compute_error_backoff

    emitted, buffered, waits = [], [], []
    agent = SimpleNamespace(
        provider="openrouter", api_key="sk-or-test", model="m", base_url="https://openrouter.ai/api/v1", log_prefix="",
        platform="desktop", _rate_limit_state=None, _client_log_context=lambda: "", _vprint=lambda *a, **k: None,
        _emit_diagnostic_status=emitted.append, _buffer_diagnostic_status=buffered.append,
        _emit_diagnostic_wait=waits.append)
    wait = compute_error_backoff(agent, _RateLimited(300), retry_count=1, max_retries=3, is_rate_limited=True,
                                 is_zai_coding_overload=False, base_url="https://openrouter.ai/api/v1", model="m")
    assert wait == 300
    assert emitted == [] and len(buffered) == 1
    assert "(attempt 1/3)" in waits[0]
