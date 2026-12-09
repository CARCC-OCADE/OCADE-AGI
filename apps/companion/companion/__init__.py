"""OCADE companion: installer step, engine supervisor, pairing client, task relay and tray UI.

Module jobs:

- ``controller``: wires everything; the only object the tray and CLI call.
- ``supervisor``: starts the engine, health-checks it, restarts it with ``backoff``.
- ``engine``: HTTP client for the engine's ``/v1/runs`` routes (the agent itself stays in the engine).
- ``relay``: claims tasks, follows run events, answers approvals through ``permissions``.
- ``queue``: ``ocade-device-tasks`` edge-function client and the local-file backend.
- ``pairing``: exchanges the 6-digit website code for a device token.
- ``token_store``: keyring first, 0600 file under the companion dir as fallback.
- ``permissions``: capability allowlist, kill switch, pause-aware approval choice.
- ``installer``: builds the command for the repository's own install scripts.
- ``tray`` and ``floating_bar``: front ends. Not imported here: they touch a display when loaded.
"""

from companion.backoff import Backoff, BackoffPolicy
from companion.config import CompanionConfig, load_config
from companion.controller import Companion, CompanionStatus, build_companion, status_text
from companion.engine import EngineClient
from companion.errors import (
    CompanionError,
    ConfigError,
    EngineError,
    PairingRejected,
    QueueError,
    StatusLocked,
    TokenStoreError,
)
from companion.pairing import PairedDevice, PairingClient, enroll, load_device
from companion.permissions import CapabilityPolicy, KillSwitch, PermissionGate, Verdict
from companion.queue import LocalFileTaskQueue, SupabaseTaskQueue, Task, TaskQueue
from companion.redact import RedactingFilter, register_secret, redact
from companion.relay import TaskRelay
from companion.supervisor import EngineSupervisor, SupervisorState
from companion.token_store import TokenStore

__all__ = [
    "Backoff",
    "BackoffPolicy",
    "CapabilityPolicy",
    "Companion",
    "CompanionConfig",
    "CompanionError",
    "CompanionStatus",
    "ConfigError",
    "EngineClient",
    "EngineError",
    "EngineSupervisor",
    "KillSwitch",
    "LocalFileTaskQueue",
    "PairedDevice",
    "PairingClient",
    "PairingRejected",
    "PermissionGate",
    "QueueError",
    "RedactingFilter",
    "StatusLocked",
    "SupabaseTaskQueue",
    "SupervisorState",
    "Task",
    "TaskQueue",
    "TaskRelay",
    "TokenStore",
    "TokenStoreError",
    "Verdict",
    "build_companion",
    "enroll",
    "load_config",
    "load_device",
    "redact",
    "register_secret",
    "status_text",
]
