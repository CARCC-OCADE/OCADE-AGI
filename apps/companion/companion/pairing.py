"""Pairing client: exchanges the 6-digit website code for a device token.

Contract: ``supabase/functions-pending/ocade-device-pair/README.md``. The code is checked locally
first, so a malformed code never leaves the machine. The website shows the code as ``123 456``, so
spaces and hyphens are dropped before the check. A refusal is described from the server's enumerated
``error`` field (or, failing that, the HTTP status); the message never carries the code or the body.
"""

import json
import re
from dataclasses import dataclass, field

import httpx

from companion.errors import PairingRejected, TokenStoreError
from companion.redact import register_secret
from companion.token_store import DEVICE_TOKEN_ACCOUNT, TokenStore

PAIR_PATH = "/functions/v1/ocade-device-pair"
_CODE = re.compile(r"[0-9]{6}")
_SEPARATORS = str.maketrans("", "", " -")

_GET_NEW_CODE = "Get a new code on the OCADE website, then pair again."
# The server answers one ``invalid_code`` for a wrong, expired or already used code on purpose,
# so the message names all three rather than guessing which one it was.
_REFUSALS = {
    "invalid_code": "That pairing code is wrong, has expired, or was already used. " + _GET_NEW_CODE,
    "too_many_attempts": "Too many wrong pairing codes from this network. Wait 10 minutes, then try again.",
    "invalid_request": "The pairing service could not read this request. Update the companion, then try again.",
    "service_unavailable": "The pairing service is unavailable right now. Try again in a few minutes.",
}


@dataclass(frozen=True)
class PairedDevice:
    device_id: str
    token: str = field(repr=False)


class PairingClient:
    def __init__(
        self,
        *,
        base_url: str,
        publishable_key: str,
        http: httpx.Client,
        device_name: str,
        platform: str,
    ) -> None:
        if not device_name or len(device_name) > 64:
            raise PairingRejected("device name must be 1-64 characters")
        self._url = base_url.rstrip("/") + PAIR_PATH
        self._key = publishable_key
        self._http = http
        self._device_name = device_name
        self._platform = platform

    def pair(self, code: str) -> PairedDevice:
        code = code.translate(_SEPARATORS)
        if not _CODE.fullmatch(code):
            raise PairingRejected("The pairing code is the 6 digits shown on the OCADE website.")
        try:
            response = self._http.post(
                self._url,
                json={"code": code, "device_name": self._device_name, "platform": self._platform},
                headers={"apikey": self._key},
            )
        except httpx.TransportError as exc:
            raise PairingRejected(
                "Could not reach the pairing service. Check your connection, then try again."
            ) from exc
        if response.status_code != 200:
            raise PairingRejected(_describe_refusal(response))
        return _parse_pairing(response)


def _describe_refusal(response: httpx.Response) -> str:
    try:
        body = response.json()
    except ValueError:
        body = None
    error = body.get("error") if isinstance(body, dict) else None
    status = response.status_code
    if isinstance(error, str) and error in _REFUSALS:
        return f"{_REFUSALS[error]} (HTTP {status})"
    if status >= 500:
        return f"The pairing service failed. Try again in a few minutes. (HTTP {status})"
    return f"Pairing code rejected. {_GET_NEW_CODE} (HTTP {status})"


def _parse_pairing(response: httpx.Response) -> PairedDevice:
    try:
        body = response.json()
    except ValueError as exc:
        raise PairingRejected("malformed pairing response") from exc
    device_id = body.get("device_id") if isinstance(body, dict) else None
    token = body.get("token") if isinstance(body, dict) else None
    if not isinstance(device_id, str) or not device_id or not isinstance(token, str) or not token:
        raise PairingRejected("malformed pairing response")
    register_secret(token)  # the bare token, so the backstop also redacts the JSON record that holds it
    return PairedDevice(device_id=device_id, token=token)


def enroll(code: str, *, client: PairingClient, store: TokenStore) -> str:
    """Pair with the website code and keep the device token. Returns where it was stored."""
    paired = client.pair(code)
    return store.save(DEVICE_TOKEN_ACCOUNT, json.dumps({"device_id": paired.device_id, "token": paired.token}))


def load_device(store: TokenStore) -> PairedDevice | None:
    """The stored device, or None when this machine has not been paired."""
    raw = store.load(DEVICE_TOKEN_ACCOUNT)
    if raw is None:
        return None
    try:
        body = json.loads(raw)
    except ValueError as exc:
        raise TokenStoreError("stored device record is corrupt; pair again") from exc
    if not isinstance(body, dict) or not isinstance(body.get("device_id"), str) or not isinstance(body.get("token"), str):
        raise TokenStoreError("stored device record is corrupt; pair again")
    register_secret(body["token"])
    return PairedDevice(device_id=body["device_id"], token=body["token"])
