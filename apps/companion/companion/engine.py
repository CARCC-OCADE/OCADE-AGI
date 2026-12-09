"""HTTP client for the engine's API server (``gateway/platforms/api_server.py``).

The companion never runs the agent itself. It starts a run, streams its events, answers approvals
and stops it, through the same ``/v1/runs`` routes any other client uses.

Auth is ``Authorization: Bearer <engine key>``. The key is only ever placed in that header.
Approval choices are restricted to ``once`` and ``deny``: the companion never grants a session-wide
or permanent approval.
"""

import json
import logging
from collections.abc import Iterator
from typing import Any, Literal
from urllib.parse import quote

import httpx

from companion.errors import EngineError
from companion.urls import require_engine_url

logger = logging.getLogger("ocade.companion.engine")

ApprovalChoice = Literal["once", "deny"]
APPROVAL_CHOICES: frozenset[str] = frozenset({"once", "deny"})
_STREAM_TIMEOUT = httpx.Timeout(10.0, read=60.0)


class EngineClient:
    def __init__(self, *, base_url: str, api_key: str, http: httpx.Client) -> None:
        require_engine_url(base_url)
        self._base = base_url.rstrip("/")
        self._api_key = api_key
        self._http = http

    def _headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {"Authorization": f"Bearer {self._api_key}"}
        if extra:
            headers.update(extra)
        return headers

    def _url(self, path: str) -> str:
        return self._base + path

    def health(self) -> bool:
        """True when ``/v1/health`` answers 200. Transport errors propagate to the caller."""
        response = self._http.get(self._url("/v1/health"), headers=self._headers())
        return response.status_code == 200

    def start_run(self, prompt: str, *, idempotency_key: str) -> str:
        response = self._http.post(
            self._url("/v1/runs"),
            json={"input": prompt},
            headers=self._headers({"Idempotency-Key": idempotency_key}),
        )
        if response.status_code not in (200, 202):
            raise EngineError(f"start run failed (HTTP {response.status_code})")
        run_id = _field(response, "run_id")
        if not run_id:
            raise EngineError("start run returned no run_id")
        return run_id

    def stream_events(self, run_id: str, last_seq: int = -1) -> Iterator[dict[str, Any]]:
        """Yield each run event as a dict; ``seq`` is set by the server on every event.

        Pass the last ``seq`` seen to resume after a drop (sent as ``Last-Event-ID``).
        """
        headers = self._headers({"Accept": "text/event-stream"})
        if last_seq >= 0:
            headers["Last-Event-ID"] = str(last_seq)
        url = self._url(f"/v1/runs/{quote(run_id, safe='')}/events")
        with self._http.stream("GET", url, headers=headers, timeout=_STREAM_TIMEOUT) as response:
            if response.status_code != 200:
                raise EngineError(f"event stream failed (HTTP {response.status_code})")
            yield from _parse_sse(response.iter_lines())

    def stop_run(self, run_id: str) -> bool:
        """Ask the engine to stop the run. False when it is no longer active (409)."""
        response = self._http.post(self._url(f"/v1/runs/{quote(run_id, safe='')}/stop"), headers=self._headers())
        if response.status_code == 409:
            return False
        if response.status_code != 200:
            raise EngineError(f"stop run failed (HTTP {response.status_code})")
        return True

    def respond_approval(self, run_id: str, request_id: str | None, choice: ApprovalChoice) -> bool:
        """Answer a pending approval. False when nothing is pending any more (409)."""
        if choice not in APPROVAL_CHOICES:
            raise ValueError("the companion answers approvals with 'once' or 'deny' only")
        body: dict[str, str] = {"choice": choice}
        if request_id:
            body["request_id"] = request_id
        response = self._http.post(
            self._url(f"/v1/runs/{quote(run_id, safe='')}/approval"), json=body, headers=self._headers())
        if response.status_code == 409:
            return False
        if response.status_code != 200:
            raise EngineError(f"approval failed (HTTP {response.status_code})")
        return True


def _field(response: httpx.Response, name: str) -> str:
    try:
        body = response.json()
    except ValueError as exc:
        raise EngineError("engine returned a non-JSON body") from exc
    value = body.get(name) if isinstance(body, dict) else None
    return value if isinstance(value, str) else ""


def _parse_sse(lines: Iterator[str]) -> Iterator[dict[str, Any]]:
    """Minimal SSE reader: ``data:`` lines join into one JSON object, a blank line ends the frame.

    A frame that is not a JSON object is skipped: one bad frame must not end the stream.
    """
    data: list[str] = []
    for line in lines:
        if line == "":
            if data:
                frame = "\n".join(data)
                data = []
                payload = _decode_frame(frame)
                if payload is not None:
                    yield payload
        elif line.startswith("data:"):
            data.append(line[5:].lstrip(" "))


def _decode_frame(frame: str) -> dict[str, Any] | None:
    try:
        payload = json.loads(frame)
    except ValueError:
        logger.debug("skipped an undecodable event frame (%d bytes)", len(frame))
        return None
    return payload if isinstance(payload, dict) else None
