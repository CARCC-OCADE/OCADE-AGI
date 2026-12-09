"""Client contract tests: ocade-device-pair and ocade-device-tasks, over real HTTP to a local fake.

The rules under test are the ones in ``supabase/functions-pending/*/README.md``. Each assertion names
the README row it checks, so a change to either side shows up here first.
"""

import httpx
import pytest

from companion.errors import PairingRejected, QueueError, StatusLocked
from companion.pairing import PairingClient
from companion.queue import SupabaseTaskQueue
from fake_cloud import CODE_TTL_SECONDS, PUBLISHABLE_KEY, FakeCloud, cloud, pair_device  # cloud: fixture


def _http() -> httpx.Client:
    # trust_env=False: the sandbox sets HTTPS_PROXY, and loopback traffic must never reach it.
    return httpx.Client(trust_env=False, timeout=5.0)


def _pairing(cloud: FakeCloud, http: httpx.Client, *, name: str = "contract-test") -> PairingClient:
    return PairingClient(
        base_url=cloud.base_url, publishable_key=PUBLISHABLE_KEY, http=http,
        device_name=name, platform="linux")


def _queue(cloud: FakeCloud, http: httpx.Client, token: str) -> SupabaseTaskQueue:
    return SupabaseTaskQueue(
        base_url=cloud.base_url, publishable_key=PUBLISHABLE_KEY, device_token=token, http=http)


# -- ocade-device-pair -------------------------------------------------------------------------------


def test_pair_200_returns_device_and_token_and_sends_only_the_publishable_key(cloud):
    cloud.issue_code("123456")
    with _http() as http:
        paired = _pairing(cloud, http).pair("123456")

    assert paired.device_id.startswith("dev-") and paired.token
    request = cloud.requests[-1]
    assert request.method == "POST" and request.target == "/functions/v1/ocade-device-pair"
    assert request.headers["apikey"] == PUBLISHABLE_KEY
    assert "authorization" not in request.headers, "no user session or device token on the pair call"
    assert request.headers["content-type"] == "application/json"
    assert request.body and b'"device_name"' in request.body


def test_malformed_code_never_leaves_the_machine(cloud):
    with _http() as http:
        client = _pairing(cloud, http)
        for bad in ("12345", "1234567", "12345a", " 123456", "", "١٢٣٤٥٦"):
            with pytest.raises(PairingRejected, match="6 digits"):
                client.pair(bad)
    assert cloud.requests == [], "a malformed code must be refused before any request"


def test_wrong_code_is_rejected_without_echoing_the_code_or_the_body(cloud):
    with _http() as http, pytest.raises(PairingRejected) as caught:
        _pairing(cloud, http).pair("000000")
    message = str(caught.value)
    assert "pairing code rejected" in message
    assert "000000" not in message
    assert "invalid_code" not in message


def test_a_used_code_is_refused_and_the_client_sends_it_only_once(cloud):
    cloud.issue_code("123456")
    with _http() as http:
        client = _pairing(cloud, http)
        client.pair("123456")
        before = len(cloud.requests)
        with pytest.raises(PairingRejected):
            client.pair("123456")
    assert len(cloud.requests) == before + 1, "one request per pair call; no silent retry of a used code"


def test_expired_code_is_refused(cloud):
    now = [1_000_000.0]
    cloud.now = lambda: now[0]
    cloud.issue_code("123456")
    now[0] += CODE_TTL_SECONDS + 1
    with _http() as http, pytest.raises(PairingRejected):
        _pairing(cloud, http).pair("123456")


def test_sixth_attempt_on_a_burned_code_gets_429(cloud):
    with _http() as http:
        client = _pairing(cloud, http)
        for _ in range(5):
            with pytest.raises(PairingRejected, match="HTTP 401"):
                client.pair("000000")
        with pytest.raises(PairingRejected, match="HTTP 429"):
            client.pair("000000")


def test_device_name_longer_than_64_characters_is_refused_locally(cloud):
    with _http() as http, pytest.raises(PairingRejected, match="1-64"):
        _pairing(cloud, http, name="x" * 65)
    assert cloud.requests == []


def test_pair_response_without_a_token_is_rejected(cloud, monkeypatch):
    cloud.issue_code("123456")
    original = cloud.handle

    def without_token(method, target, headers, body):
        status, payload = original(method, target, headers, body)
        return status, {"device_id": payload.get("device_id")} if status == 200 else payload

    monkeypatch.setattr(cloud, "handle", without_token)
    with _http() as http, pytest.raises(PairingRejected, match="malformed"):
        _pairing(cloud, http).pair("123456")


# -- ocade-device-tasks: auth -----------------------------------------------------------------------


def test_every_tasks_call_carries_bearer_and_apikey_and_no_token_in_the_url(cloud):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        queue = _queue(cloud, http, token)
        queue.list_queued()
        queue.claim(task_id)
        queue.report(task_id, "running")

    tasks_calls = [r for r in cloud.requests if r.target.startswith("/functions/v1/ocade-device-tasks")]
    assert len(tasks_calls) == 3
    for call in tasks_calls:
        assert call.headers["authorization"] == f"Bearer {token}"
        assert call.headers["apikey"] == PUBLISHABLE_KEY
        assert token not in call.target, "the device token must never appear in a path or query"


def test_missing_or_unknown_token_is_401_with_a_pair_again_message(cloud):
    device_id, _ = pair_device(cloud)
    cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        with pytest.raises(QueueError, match="pair this machine again"):
            _queue(cloud, http, "not-a-real-token").list_queued()
        cloud.revoke_all_tokens()
        with pytest.raises(QueueError, match="HTTP 401"):
            _queue(cloud, http, "anything").list_queued()


# -- ocade-device-tasks: list and claim -------------------------------------------------------------


def test_list_returns_only_this_devices_queued_tasks_oldest_first(cloud):
    device_id, token = pair_device(cloud)
    other_id, _ = pair_device(cloud, code="654321")
    first = cloud.add_task(device_id, "chat.run", "one")
    cloud.add_task(other_id, "chat.run", "someone else's")
    second = cloud.add_task(device_id, "chat.run", "two")
    claimed = cloud.add_task(device_id, "chat.run", "already claimed")
    cloud.tasks[claimed].status = "claimed"

    with _http() as http:
        rows = _queue(cloud, http, token).list_queued()

    assert [t.id for t in rows] == [first, second]
    assert rows[0].created_at < rows[1].created_at


def test_list_is_capped_at_twenty_oldest(cloud):
    device_id, token = pair_device(cloud)
    ids = [cloud.add_task(device_id, "chat.run", f"p{i}") for i in range(25)]
    with _http() as http:
        rows = _queue(cloud, http, token).list_queued()
    assert [t.id for t in rows] == ids[:20]


def test_claim_is_won_once_and_a_second_claim_is_409_claimed_false(cloud):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        queue = _queue(cloud, http, token)
        assert queue.claim(task_id) is True
        assert queue.claim(task_id) is False
    assert cloud.status(task_id) == "claimed"


def test_another_devices_task_cannot_be_claimed(cloud):
    owner_id, _ = pair_device(cloud)
    _, intruder_token = pair_device(cloud, code="654321")
    task_id = cloud.add_task(owner_id, "chat.run", "hello")
    with _http() as http:
        assert _queue(cloud, http, intruder_token).claim(task_id) is False
    assert cloud.status(task_id) == "queued"


# -- ocade-device-tasks: PATCH and the status machine ----------------------------------------------


@pytest.mark.parametrize(
    "statuses",
    [["running", "completed"], ["running", "failed"], ["running", "stopped"], ["running", "handed_over"], ["failed"]],
)
def test_legal_transitions_from_claimed_are_accepted(cloud, statuses):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        queue = _queue(cloud, http, token)
        queue.claim(task_id)
        for status in statuses:
            queue.report(task_id, status)
    assert cloud.status(task_id) == statuses[-1]


def test_queued_task_can_be_denied(cloud):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "shell.exec", "hello")
    with _http() as http:
        _queue(cloud, http, token).report(task_id, "denied", "capability_not_allowed")
    assert cloud.status(task_id) == "denied"
    assert cloud.tasks[task_id].reason == "capability_not_allowed"


def test_a_move_the_machine_does_not_list_is_invalid_transition_not_locked(cloud):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        queue = _queue(cloud, http, token)
        queue.claim(task_id)
        queue.report(task_id, "running")
        queue.report(task_id, "completed")
        with pytest.raises(QueueError) as caught:
            queue.report(task_id, "failed")  # completed is terminal
    assert not isinstance(caught.value, StatusLocked)
    assert "HTTP 409" in str(caught.value)
    assert cloud.status(task_id) == "completed"


def test_queued_to_running_skips_claim_and_is_invalid(cloud):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http, pytest.raises(QueueError, match="HTTP 409"):
        _queue(cloud, http, token).report(task_id, "running")
    assert cloud.status(task_id) == "queued"


@pytest.mark.parametrize("sticky", ["stopped", "handed_over"])
@pytest.mark.parametrize("late", ["completed", "failed", "running"])
def test_sticky_statuses_raise_status_locked_for_any_later_update(cloud, sticky, late):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        queue = _queue(cloud, http, token)
        queue.claim(task_id)
        queue.report(task_id, "running")
        queue.report(task_id, sticky)
        with pytest.raises(StatusLocked):
            queue.report(task_id, late)
    assert cloud.status(task_id) == sticky
    assert cloud.requests[-1].target.endswith(task_id)


@pytest.mark.parametrize("unknown", ["paused", "done", "queued", "RUNNING", ""])
def test_unknown_or_non_device_statuses_are_refused_before_any_request(cloud, unknown):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    before = len(cloud.requests)
    with _http() as http, pytest.raises(QueueError, match="unknown task status"):
        _queue(cloud, http, token).report(task_id, unknown)
    assert len(cloud.requests) == before


def test_reason_is_truncated_to_500_characters(cloud):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        queue = _queue(cloud, http, token)
        queue.claim(task_id)
        queue.report(task_id, "failed", "x" * 800)
    assert len(cloud.tasks[task_id].reason) == 500


def test_a_server_error_on_report_is_a_queue_error_not_a_silent_success(cloud):
    device_id, token = pair_device(cloud)
    task_id = cloud.add_task(device_id, "chat.run", "hello")
    with _http() as http:
        queue = _queue(cloud, http, token)
        queue.claim(task_id)
        cloud.fail_next_patch = 500
        with pytest.raises(QueueError, match="HTTP 500"):
            queue.report(task_id, "running")
    assert cloud.status(task_id) == "claimed"
