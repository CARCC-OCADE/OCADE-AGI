"""Exponential backoff used by the supervisor restarts and the relay reconnects.

Deterministic on purpose (no jitter) so the delays are assertable in tests; a single companion
per machine does not create a thundering herd.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class BackoffPolicy:
    base: float = 1.0
    factor: float = 2.0
    cap: float = 60.0

    def __post_init__(self) -> None:
        if self.base <= 0 or self.factor < 1 or self.cap < self.base:
            raise ValueError("backoff needs base > 0, factor >= 1 and cap >= base")


class Backoff:
    """Hands out ``base * factor**n`` seconds, capped, until ``reset()`` is called."""

    def __init__(self, policy: BackoffPolicy | None = None) -> None:
        self._policy = policy or BackoffPolicy()
        self._attempt = 0

    @property
    def attempts(self) -> int:
        return self._attempt

    def next_delay(self) -> float:
        delay = min(self._policy.cap, self._policy.base * self._policy.factor ** self._attempt)
        self._attempt += 1
        return delay

    def reset(self) -> None:
        self._attempt = 0
