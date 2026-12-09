"""Secrets: the token never reaches a log, the file fallback is 0600, and the redaction backstop works."""

import json
import logging
import os
import sys

import httpx
import pytest
from keyring.errors import NoKeyringError

from companion.errors import PairingRejected, TokenStoreError
from companion.pairing import PairedDevice, PairingClient, enroll, load_device
from companion.queue import SupabaseTaskQueue
from companion.redact import RedactingFilter, register_secret
from companion.token_store import DEVICE_TOKEN_ACCOUNT, ENGINE_KEY_ACCOUNT, TokenStore
from support import ENGINE_KEY, FakeEngine, MemoryKeyring, NoBackendKeyring, make_harness, terminal_event

TOKEN = "device-token-0123456789abcdefghijklmnopqrstuvwxyz"
CODE = "123456"


def _pairing_handler(request: httpx.Request) -> httpx.Response:
    if json.loads(request.content).get("code") != CODE:
        return httpx.Response(401, json={"error": "invalid_code"})
    return httpx.Response(200, json={"device_id": "dev-1", "token": TOKEN})


def test_token_and_engine_key_never_reach_the_logs(state_dir, debug_logs):
    store = TokenStore(state_dir, MemoryKeyring())
    store.save(ENGINE_KEY_ACCOUNT, ENGINE_KEY)
    client = PairingClient(
        base_url="https://project.test", publishable_key="pk-test",
        http=httpx.Client(transport=httpx.MockTransport(_pairing_handler)),
        device_name="companion-test", platform="linux")
    enroll(CODE, client=client, store=store)
    device = load_device(store)
    assert device is not None

    # Positive control: the token does travel to the server, in the Authorization header only.
    seen: list[httpx.Request] = []

    def queue_handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"tasks": []})

    queue = SupabaseTaskQueue(
        base_url="https://project.test", publishable_key="pk-test", device_token=device.token,
        http=httpx.Client(transport=httpx.MockTransport(queue_handler)))
    queue.list_queued()
    assert seen[0].headers["authorization"] == f"Bearer {TOKEN}"
    assert TOKEN not in str(seen[0].url)

    harness = make_harness(state_dir, engine=FakeEngine())
    harness.add_task("t1")
    harness.engine.script("run-1", [terminal_event(seq=1)])
    harness.relay.poll_once()
    harness.relay.pump()

    assert TOKEN not in debug_logs.text
    assert ENGINE_KEY not in debug_logs.text
    for record in debug_logs.records:
        assert TOKEN not in record.getMessage()
        assert ENGINE_KEY not in record.getMessage()


def test_token_is_hidden_from_repr_and_pairing_errors(state_dir):
    device = PairedDevice(device_id="dev-1", token=TOKEN)
    assert TOKEN not in repr(device)
    with pytest.raises(PairingRejected) as excinfo:
        PairingClient(
            base_url="https://project.test", publishable_key="pk",
            http=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(401, text=TOKEN))),
            device_name="x", platform="linux").pair(CODE)
    assert TOKEN not in str(excinfo.value)


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX file modes; Windows uses ACLs")
def test_file_fallback_is_mode_0600_when_no_keyring_exists(state_dir):
    store = TokenStore(state_dir, NoBackendKeyring())

    where = store.save(DEVICE_TOKEN_ACCOUNT, TOKEN)

    assert where == "file"
    path = state_dir / f"{DEVICE_TOKEN_ACCOUNT}.secret"
    assert path.exists()
    assert os.stat(path).st_mode & 0o777 == 0o600
    assert os.stat(state_dir).st_mode & 0o077 == 0, "the companion directory is private too"
    assert store.load(DEVICE_TOKEN_ACCOUNT) == TOKEN


@pytest.mark.skipif(os.name == "nt", reason="POSIX mode bits")
def test_a_fallback_secret_file_that_is_not_0600_is_refused_and_the_value_stays_out_of_the_error(state_dir):
    store = TokenStore(state_dir, NoBackendKeyring())
    store.save(DEVICE_TOKEN_ACCOUNT, TOKEN)
    path = state_dir / f"{DEVICE_TOKEN_ACCOUNT}.secret"
    os.chmod(path, 0o644)  # another user on this machine could read it

    with pytest.raises(TokenStoreError) as refusal:
        store.load(DEVICE_TOKEN_ACCOUNT)

    assert str(path) in str(refusal.value), "the error says which file and how to fix it"
    assert TOKEN not in str(refusal.value)
    os.chmod(path, 0o600)
    assert store.load(DEVICE_TOKEN_ACCOUNT) == TOKEN


def test_keyring_is_preferred_and_a_stale_file_is_removed(state_dir):
    fallback = TokenStore(state_dir, NoBackendKeyring())
    fallback.save(DEVICE_TOKEN_ACCOUNT, TOKEN)
    keyring_store = TokenStore(state_dir, MemoryKeyring())

    assert keyring_store.save(DEVICE_TOKEN_ACCOUNT, TOKEN) == "keyring"

    assert not (state_dir / f"{DEVICE_TOKEN_ACCOUNT}.secret").exists()
    assert keyring_store.load(DEVICE_TOKEN_ACCOUNT) == TOKEN


def test_the_bare_token_is_redacted_even_inside_the_stored_json_record(state_dir):
    from companion.redact import redact

    store = TokenStore(state_dir, MemoryKeyring())
    store.save(DEVICE_TOKEN_ACCOUNT, json.dumps({"device_id": "dev-1", "token": TOKEN}))
    device = load_device(store)
    assert device is not None
    assert TOKEN not in redact(f"stored record: {{'token': '{TOKEN}'}}")


def test_only_known_accounts_can_be_stored(state_dir):
    with pytest.raises(TokenStoreError):
        TokenStore(state_dir, MemoryKeyring()).save("anything-else", TOKEN)


def test_a_store_with_no_backend_and_no_file_reports_nothing_stored(state_dir):
    store = TokenStore(state_dir, NoBackendKeyring())
    assert store.load(DEVICE_TOKEN_ACCOUNT) is None
    with pytest.raises(NoKeyringError):
        NoBackendKeyring().get_password("ocade-companion", "x")


def test_redaction_backstop_removes_a_registered_secret_from_messages_and_tracebacks():
    register_secret("secret-value-for-redaction")
    captured: list[str] = []

    class Capture(logging.Handler):
        def emit(self, record: logging.LogRecord) -> None:
            captured.append(self.format(record))

    handler = Capture()
    handler.addFilter(RedactingFilter())
    logger = logging.getLogger("ocade.companion.test_redaction")
    logger.addHandler(handler)
    logger.propagate = False
    try:
        logger.warning("token is %s", "secret-value-for-redaction")
        try:
            raise ValueError("bad value secret-value-for-redaction")
        except ValueError:
            logger.exception("failed")
    finally:
        logger.removeHandler(handler)
        logger.propagate = True

    joined = "\n".join(captured)
    assert "secret-value-for-redaction" not in joined
    assert "[redacted]" in joined
