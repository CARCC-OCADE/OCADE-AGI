"""The instant channel: ocade.in tells this computer that a task is waiting, so it starts at once instead of at the
next poll. The message carries no task, only "look now"; the task itself is fetched with this device's own token.
Polling stays on as the backup, slowly while the channel is up and quickly when it is not."""

from __future__ import annotations

import json
import threading
import time
from urllib.parse import urlencode

from . import stop

HEARTBEAT = 25.0


class Wake:
    def __init__(self, on_wake, connect=None):
        self.on_wake, self._connect = on_wake, connect
        self.up = threading.Event()
        self._info: dict = {}
        self._stop = threading.Event()
        self._socket = None
        self._thread: threading.Thread | None = None

    def use(self, info: dict | None) -> None:
        """Called with the channel details that come with every poll; starts or moves the connection when they change."""
        if not info or not info.get("key") or info == self._info:
            return
        self._info = dict(info)
        if self._thread is None:
            self._thread = threading.Thread(target=self._run, daemon=True)
            self._thread.start()
        elif self._socket is not None:
            self._socket.close()

    def close(self) -> None:
        self._stop.set()
        if self._socket is not None:
            self._socket.close()

    def _open(self, info: dict):
        if self._connect:
            return self._connect(info)
        import websocket

        return websocket.create_connection(f"{info['url']}?{urlencode({'apikey': info['key'], 'vsn': '1.0.0'})}", timeout=10)

    def _run(self) -> None:
        wait = 1.0
        while not self._stop.is_set():
            info = self._info
            try:
                self._socket = self._open(info)
                self._listen(self._socket, info)
                wait = 1.0
            except Exception:  # health: allow BLE001 -- any failure means the same thing: poll, and try again shortly
                pass
            self.up.clear()
            self._stop.wait(wait)
            wait = min(wait * 2, 30)

    def _listen(self, socket, info: dict) -> None:
        import websocket

        topic = "realtime:" + info["topic"]
        socket.send(json.dumps({"topic": topic, "event": "phx_join", "ref": "1", "payload": {"config": {"broadcast": {"self": False}, "private": False}}}))
        beat = time.monotonic()
        socket.settimeout(1)
        while not self._stop.is_set() and info == self._info:
            if time.monotonic() - beat > HEARTBEAT:
                socket.send(json.dumps({"topic": "phoenix", "event": "heartbeat", "payload": {}, "ref": "h"}))
                beat = time.monotonic()
            try:
                text = socket.recv()
            except websocket.WebSocketTimeoutException:
                continue
            if not text:
                return
            message = json.loads(text)
            if message.get("event") == "phx_reply" and message.get("ref") == "1":
                if message["payload"].get("status") != "ok":
                    return
                self.up.set()
                self.on_wake()  # anything queued while the channel was down
            elif message.get("event") in ("phx_error", "phx_close"):
                return
            elif message.get("event") == "broadcast" and message.get("topic") == topic:
                body = (message.get("payload") or {}).get("payload") or {}
                if body.get("status") == "cancelled":
                    stop.cancel(str(body.get("task", "")))  # stopped on the phone or website: halt now
                else:
                    self.on_wake()
        socket.close()
