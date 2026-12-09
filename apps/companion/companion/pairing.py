"""Pairing client: exchanges the 6-digit website code for a device token.

Contract: ``supabase/functions-pending/ocade-device-pair/README.md``. The code is checked locally
first, so a malformed code never leaves the machine. Every refusal raises the same message, which
carries neither the code nor the response body.
"""

import json
import re
from dataclasses import dataclass, field

import httpx

from companion.errors import PairingRejected, TokenStoreError
from companion.redact import register_secret
from companion.token_store import DEVICE_TOKEN_ACCOUNT, TokenStore
from companion.urls import require_https

PAIR_PATH = "/functions/v1/ocade-device-pair"
_CODE = re.compile(r"[0-9]{6}")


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
        require_https(base_url, "supabase_url")
        self._url = base_url.rstrip("/") + PAIR_PATH
        self._key = publishable_key
        self._http = http
        self._device_name = device_name
        self._platform = platform

    def pair(self, code: str) -> PairedDevice:
        if not _CODE.fullmatch(code):
            raise PairingRejected("pairing code must be exactly 6 digits")
        response = self._http.post(
            self._url,
            json={"code": code, "device_name": self._device_name, "platform": self._platform},
            headers={"apikey": self._key},
        )
        if response.status_code != 200:
            raise PairingRejected(f"pairing code rejected (HTTP {response.status_code})")
        return _parse_pairing(response)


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
