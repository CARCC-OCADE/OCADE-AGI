"""Remote media consumes bounded decoded bytes and closes rejected responses."""
import asyncio

import httpx
import pytest
from fastapi import HTTPException

from ocade_cli.web_routers import files


class CountingBody(httpx.AsyncByteStream):
    def __init__(self):
        self.reads = 0
        self.closed = False

    async def __aiter__(self):
        for _ in range(100):
            self.reads += 1
            yield b"abcd"

    async def aclose(self):
        self.closed = True


def transport_client(monkeypatch, body, headers):
    client_type = httpx.AsyncClient
    transport = httpx.MockTransport(lambda request: httpx.Response(200, headers=headers, stream=body))
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: client_type(transport=transport, **kwargs))
    monkeypatch.setattr(files, "_MEDIA_MAX_BYTES", 8)


@pytest.mark.asyncio
async def test_oversized_media_stops_reading_and_closes_the_response(monkeypatch):
    body = CountingBody()
    transport_client(monkeypatch, body, {"content-type": "image/png"})
    with pytest.raises(HTTPException) as error:
        await files._media_proxy_get("https://v3.fal.media/image.png")
    assert error.value.status_code == 413
    assert body.reads == 3, "stop at the first chunk beyond the byte budget"
    assert body.closed


@pytest.mark.asyncio
async def test_declared_oversize_media_is_rejected_before_body_read(monkeypatch):
    body = CountingBody()
    transport_client(monkeypatch, body, {"content-type": "image/png", "content-length": "400"})
    with pytest.raises(HTTPException) as error:
        await files._media_proxy_get("https://v3.fal.media/image.png")
    assert error.value.status_code == 413
    assert body.reads == 0
    assert body.closed


@pytest.mark.asyncio
@pytest.mark.parametrize("destination", ["https://v3.fal.media/final.png", "http://127.0.0.1/private"])
async def test_redirects_validate_destination_before_contact(monkeypatch, destination):
    contacted = []
    client_type = httpx.AsyncClient

    def respond(request):
        contacted.append(str(request.url))
        if len(contacted) == 1:
            return httpx.Response(302, headers={"location": destination})
        return httpx.Response(200, headers={"content-type": "image/png"}, content=b"image")

    transport = httpx.MockTransport(respond)
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: client_type(transport=transport, **kwargs))
    initial = "https://v3.fal.media/start.png"
    if "127.0.0.1" in destination:
        with pytest.raises(HTTPException) as error:
            await files._media_proxy_get(initial)
        assert error.value.status_code == 403
        assert contacted == [initial]
    else:
        response = await files._media_proxy_get(initial)
        assert response.content == b"image"
        assert contacted == [initial, destination]


@pytest.mark.asyncio
async def test_total_deadline_closes_a_stalled_stream(monkeypatch):
    class StalledBody(CountingBody):
        async def __aiter__(self):
            yield b"a"
            await asyncio.Event().wait()

    body = StalledBody()
    transport_client(monkeypatch, body, {"content-type": "image/png"})
    monkeypatch.setattr(files, "_MEDIA_PROXY_TIMEOUT_S", 2)
    with pytest.raises(HTTPException) as error:
        await files._media_proxy_get("https://v3.fal.media/stalled.png")
    assert error.value.status_code == 504
    assert body.closed
