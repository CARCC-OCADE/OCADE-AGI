"""Exception types shared by the companion modules."""


class CompanionError(Exception):
    """Base class for every error the companion raises on purpose."""


class ConfigError(CompanionError):
    """The companion config file has an unknown key or a wrong type."""


class PairingRejected(CompanionError):
    """The pairing code was malformed or the server refused it."""


class TokenStoreError(CompanionError):
    """A secret could not be read or written by any storage backend."""


class EngineError(CompanionError):
    """The engine answered with an unexpected status."""


class QueueError(CompanionError):
    """A task queue call failed."""


class StatusLocked(QueueError):
    """The task is in a sticky status (stopped or handed_over) and cannot change."""
