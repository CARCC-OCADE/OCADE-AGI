import { assertEquals } from "jsr:@std/assert@^1.0.0";

import { handleOnlineIntelligence, type OnlineHandlerDependencies } from "./edge-handler.ts";

const ORIGIN = "https://app.example.test";
const URL_GENERATE = "https://fn.example.test/functions/v1/ocade-intelligence";
const MIB = 1024 * 1024;

function deps(overrides: Partial<OnlineHandlerDependencies> = {}): OnlineHandlerDependencies {
  return {
    allowedOrigins: new Set([ORIGIN]),
    providerReady: true,
    verifyJwt: async () => null,
    claimPermit: async () => ({ ok: true }),
    callProvider: async () => new Response("", { status: 500 }),
    ...overrides,
  };
}

/** A body that counts every byte the handler pulls from it, so a test can see whether it was buffered. */
function countedBody(chunkCount: number) {
  const pulled = { bytes: 0 };
  const chunk = new Uint8Array(MIB);
  let sent = 0;
  // highWaterMark 0: the stream produces only when read, so a count of zero means nothing was read.
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= chunkCount) {
        controller.close();

        return;
      }
      sent += 1;
      pulled.bytes += chunk.byteLength;
      controller.enqueue(chunk);
    },
  }, { highWaterMark: 0 });

  return { stream, pulled };
}

function generate(body: ReadableStream<Uint8Array>, token: string): Request {
  return new Request(URL_GENERATE, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", authorization: `Bearer ${token}` },
    body,
    duplex: "half",
  } as RequestInit);
}

Deno.test("an unauthenticated request with a large body is refused before the body is read", async () => {
  const { stream, pulled } = countedBody(64);
  const response = await handleOnlineIntelligence(generate(stream, "not-a-valid-token"), deps());

  assertEquals(response.status, 401);
  assertEquals(pulled.bytes, 0);
});

Deno.test("an authenticated body past the cap is stopped while streaming, not buffered whole", async () => {
  const { stream, pulled } = countedBody(64);
  const response = await handleOnlineIntelligence(
    generate(stream, "valid-token"),
    deps({ verifyJwt: async () => ({ userId: "user-1" }) }),
  );

  assertEquals(response.status, 413);
  assertEquals((await response.json()).error, "request_too_large");
  // The cap is 24 MiB. The reader stops within one chunk of it, far short of the 64 MiB offered.
  assertEquals(pulled.bytes <= 25 * MIB, true);
});

/** A one-frame Gemini stream whose grounding source carries the given URI. */
function groundedStream(uri: string): Response {
  const frame = {
    candidates: [{
      content: { parts: [{ text: "Answer" }] },
      finishReason: "STOP",
      groundingMetadata: { groundingChunks: [{ web: { uri, title: "Source" } }] },
    }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
  };

  return new Response(`data: ${JSON.stringify(frame)}\n\n`, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

Deno.test("a grounding source with a parenthesis cannot break the Markdown link it is written into", async () => {
  const response = await handleOnlineIntelligence(
    authorised(),
    deps({
      verifyJwt: async () => ({ userId: "user-1" }),
      callProvider: async () => groundedStream("https://a.example/x)y"),
    }),
  );
  const text = await response.text();

  assertEquals(text.includes("https://a.example/x)y"), false);
  assertEquals(text.includes("(https://a.example/x%29y)"), true);
});

const SURFACE_BODY = {
  messages: [{ role: "user", content: "hi" }],
  tools: [],
  attachments: [],
  privacy: { onlineInferenceConsented: true, sealed: false },
  generationId: "g1",
  idempotencyKey: "k1",
  surface: "chat",
  permit: { id: "p1", generationId: "g1", idempotencyKey: "k1", source: "server", surface: "chat" },
};

function authorised(): Request {
  return new Request(URL_GENERATE, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", authorization: "Bearer valid-token" },
    body: JSON.stringify(SURFACE_BODY),
  });
}

Deno.test("a claim that throws is a JSON 503 with CORS, not a platform 500", async () => {
  const response = await handleOnlineIntelligence(
    authorised(),
    deps({
      verifyJwt: async () => ({ userId: "user-1" }),
      claimPermit: async () => {
        throw new Error("network down");
      },
    }),
  );

  assertEquals(response.status, 503);
  assertEquals(response.headers.get("access-control-allow-origin"), ORIGIN);
  assertEquals(response.headers.get("content-type")?.startsWith("application/json"), true);
  assertEquals((await response.json()).error, "service_unavailable");
});

Deno.test("a token check that throws is a JSON 503 with CORS, and an unlisted origin gets no CORS", async () => {
  const throwing = deps({
    verifyJwt: async () => {
      throw new Error("auth server unreachable");
    },
  });

  const thrown = await handleOnlineIntelligence(authorised(), throwing);

  assertEquals(thrown.status, 503);
  assertEquals(thrown.headers.get("access-control-allow-origin"), ORIGIN);

  const unlisted = new Request(URL_GENERATE, {
    method: "POST",
    headers: { origin: "https://evil.example.test", "content-type": "application/json", authorization: "Bearer x" },
    body: "{}",
  });
  const refused = await handleOnlineIntelligence(unlisted, throwing);

  assertEquals(refused.status, 403);
  assertEquals(refused.headers.get("access-control-allow-origin"), null);
});
