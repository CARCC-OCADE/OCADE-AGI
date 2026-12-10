"""Pairing client: the code exchange, its refusals, and what is stored afterwards."""

import json

import httpx
import pytest

from companion.errors import PairingRejected
from companion.pairing import PairingClient, enroll, load_device
from companion.token_store import DEVICE_TOKEN_ACCOUNT, TokenStore
from support import MemoryKeyring

BASE = "https://project.test"
GOOD_CODE = "123456"
TOKEN = "device-token-0123456789abcdefghijklmnopqrstuvwxyz"


def pairing_server(expected_code: str = GOOD_CODE, *, body_override: dict | None = None):
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        body = json.loads(request.content)
        if body.get("code") != expected_code:
            return httpx.Response(401, json={"error": "invalid_code"})
        if body_override is not None:
            return httpx.Response(200, json=body_override)
        return httpx.Response(200, json={"device_id": "dev-1", "token": TOKEN})

    return handler, seen


def client_for(handler, name: str = "companion-test") -> PairingClient:
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return PairingClient(base_url=BASE, publishable_key="pk-test", http=http, device_name=name, platform="linux")


def test_wrong_pairing_code_is_rejected_and_stores_nothing(state_dir):
    handler, seen = pairing_server()
    store = TokenStore(state_dir, MemoryKeyring())

    with pytest.raises(PairingRejected) as excinfo:
        enroll("654321", client=client_for(handler), store=store)

    assert len(seen) == 1, "the server did see the attempt"
    assert store.load(DEVICE_TOKEN_ACCOUNT) is None
    assert load_device(store) is None
    assert "654321" not in str(excinfo.value), "the rejection names no code"


@pytest.mark.parametrize("bad", ["12345", "1234567", "12a456", "12 345", "123_456", "", "１２３４５６"])
def test_malformed_code_never_leaves_the_machine(bad, state_dir):
    handler, seen = pairing_server()
    with pytest.raises(PairingRejected):
        client_for(handler).pair(bad)
    assert seen == []


def test_correct_code_stores_the_device_token(state_dir):
    handler, seen = pairing_server()
    store = TokenStore(state_dir, MemoryKeyring())

    where = enroll(GOOD_CODE, client=client_for(handler), store=store)

    assert where == "keyring"
    device = load_device(store)
    assert device is not None and device.device_id == "dev-1" and device.token == TOKEN
    request = seen[0]
    assert request.headers["apikey"] == "pk-test"
    assert str(request.url) == BASE + "/functions/v1/ocade-device-pair"


def test_the_pairing_request_carries_no_token_and_no_session(state_dir):
    handler, seen = pairing_server()
    client_for(handler).pair(GOOD_CODE)
    assert "authorization" not in seen[0].headers


@pytest.mark.parametrize("payload", [{"token": TOKEN}, {"device_id": "d", "token": ""}, ["not", "an", "object"]])
def test_a_malformed_pairing_answer_is_rejected(payload):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    with pytest.raises(PairingRejected):
        client_for(handler).pair(GOOD_CODE)


def test_device_name_is_bounded(state_dir):
    handler, _ = pairing_server()
    with pytest.raises(PairingRejected):
        client_for(handler, name="x" * 65)


@pytest.mark.parametrize("typed", ["123 456", "123-456", " 123456 "])
def test_the_code_as_the_website_shows_it_pairs(typed):
    handler, seen = pairing_server()
    client_for(handler).pair(typed)
    assert json.loads(seen[0].content)["code"] == GOOD_CODE


def refusing(status: int, body):
    def handler(request: httpx.Request) -> httpx.Response:
        if body is None:
            return httpx.Response(status, content=b"<html>gateway error " + GOOD_CODE.encode() + b"</html>")
        return httpx.Response(status, json=body)

    return handler


def rejection(handler) -> str:
    with pytest.raises(PairingRejected) as excinfo:
        client_for(handler).pair(GOOD_CODE)
    message = str(excinfo.value)
    assert GOOD_CODE not in message, "a refusal never echoes the code or the body"
    return message.lower()


def test_a_wrong_expired_or_used_code_tells_the_user_to_get_a_new_one():
    message = rejection(refusing(401, {"error": "invalid_code"}))
    assert "expired" in message and "already used" in message and "new code" in message


def test_too_many_attempts_tells_the_user_to_wait():
    assert "wait" in rejection(refusing(429, {"error": "too_many_attempts"}))


@pytest.mark.parametrize(
    ("status", "body"),
    [(503, {"error": "service_unavailable"}), (502, None), (500, {"error": "something_new"})],
)
def test_a_server_failure_says_try_again_later(status, body):
    message = rejection(refusing(status, body))
    assert "try again" in message and "new code" not in message


def test_an_unknown_refusal_falls_back_to_the_status_and_a_new_code():
    message = rejection(refusing(403, {"error": "<script>" + GOOD_CODE}))
    assert "http 403" in message and "new code" in message


def test_an_unreachable_service_is_a_pairing_error_not_a_crash(state_dir):
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    store = TokenStore(state_dir, MemoryKeyring())
    with pytest.raises(PairingRejected) as excinfo:
        enroll(GOOD_CODE, client=client_for(handler), store=store)
    assert "reach" in str(excinfo.value)
    assert load_device(store) is None
