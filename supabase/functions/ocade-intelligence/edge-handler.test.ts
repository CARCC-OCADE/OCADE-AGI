// deno-lint-ignore-file require-await -- test fakes are async to match the dependency contracts they stand in for
import { assert, deepEqual, equal, match } from "../_testing/assert.ts";

import { handleOnlineIntelligence, type OnlineHandlerDependencies } from "./edge-handler.ts";
import { ONLINE_MODEL_REGISTRY_VERSION, resolveOnlineModels } from "./online-models.ts";
import type { HealthRecord } from "./operation-health.ts";

const origin = "https://ocade.in";
const endpoint = "https://fixture.supabase.co/functions/v1/ocade-intelligence";
const mebibyte = 1_048_576;

function body(messages: unknown[] = [{ role: "user", content: "Who are you?" }], extra: Record<string, unknown> = {}) {
  return {
    permit: { id: "permit", generationId: "generation", idempotencyKey: "intent", surface: "chat", source: "server" },
    generationId: "generation",
    idempotencyKey: "intent",
    surface: "chat",
    messages,
    tools: [],
    attachments: [],
    privacy: { onlineInferenceConsented: true, sealed: false },
    ...extra,
  };
}

function request(payload: unknown = body()): Request {
  return new Request(endpoint, {
    method: "POST",
    headers: { origin, authorization: "Bearer fixture-session", "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function answer(text: string, candidate: Record<string, unknown> = {}): Response {
  const frame = {
    candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP", ...candidate }],
    usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4 },
  };

  return new Response(`data: ${JSON.stringify(frame)}\n\n`, { headers: { "content-type": "text/event-stream" } });
}

function harness(overrides: Partial<OnlineHandlerDependencies> = {}) {
  const records: HealthRecord[] = [];
  const slots: string[] = [];

  const deps: OnlineHandlerDependencies = {
    allowedOrigins: new Set([origin]),
    providerReady: true,
    verifyJwt: async () => ({ userId: "fixture-user" }),
    claimPermit: async () => ({ ok: true }),
    callProvider: async ({ slot }) => {
      slots.push(slot);

      return answer("I am OCADE.");
    },
    observe: (record) => records.push(record),
    sleep: async () => undefined,
    ...overrides,
  };

  return { deps, records, slots };
}

function events(text: string): Array<Record<string, unknown>> {
  return text
    .split("\n\n")
    .filter((frame) => frame.startsWith("data: "))
    .map((frame) => JSON.parse(frame.slice(6)) as Record<string, unknown>);
}

function finalText(text: string): string {
  const final = events(text).find((event) => event.type === "final") as
    | { response: { text: string } }
    | undefined;

  assert(final, "the stream must end with a final event");

  return final.response.text;
}

Deno.test("the boundary answers a valid request with a stable identity and no key in the stream", async () => {
  const { deps, slots } = harness();
  const response = await handleOnlineIntelligence(request(), deps);
  const text = await response.text();

  equal(response.status, 200);
  match(text, /I am OCADE\./);
  deepEqual(slots, ["primary"]);
  assert(!text.includes("fixture-session"));
});

Deno.test("Gemini quota stays on the original key and never rotates to evade limits", async () => {
  const { deps, slots } = harness({
    providerSlots: ["primary", "secondary", "tertiary"],
    callProvider: async ({ slot }) => {
      slots.push(slot);

      return new Response("{}", { status: 429 });
    },
  });

  const response = await handleOnlineIntelligence(request(), deps);

  equal(response.status, 429);
  deepEqual(slots, ["primary", "primary", "primary"]);
});

Deno.test("a content-blocked or truncated stream never reports a successful final result", async () => {
  for (const [frame, code] of [
    ['data: {"promptFeedback":{"blockReason":"SAFETY"}}\n\n', "content_blocked"],
    ['data: {"candidates":[', "provider_failed"],
  ] as const) {
    const { deps } = harness({ callProvider: async () => new Response(frame) });
    const text = await (await handleOnlineIntelligence(request(), deps)).text();

    assert(text.includes(`"code":"${code}"`), text);
    assert(!text.includes('"type":"final"'), text);
  }
});

Deno.test("an unauthenticated chunked body is refused at the cap instead of being read to the end", async () => {
  const { deps, slots } = harness();
  const chunk = new Uint8Array(mebibyte).fill(97);
  let pulled = 0;

  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      controller.enqueue(chunk);

      if (pulled >= 64) {controller.close();}
    },
  });

  const response = await handleOnlineIntelligence(
    new Request(endpoint, {
      method: "POST",
      headers: { origin, authorization: "Bearer fixture-session", "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit),
    deps,
  );

  equal(response.status, 413);
  assert(pulled <= 27, `the body was read ${pulled} MiB deep before refusal`);
  deepEqual(slots, []);
});

Deno.test("a settlement that cannot be reached answers 503 with CORS and a stable error", async () => {
  const { deps, records, slots } = harness({
    claimPermit: async () => {
      throw new Error("internal detail that must not reach the browser");
    },
  });

  const response = await handleOnlineIntelligence(request(), deps);
  const text = await response.text();

  equal(response.status, 503);
  equal(response.headers.get("access-control-allow-origin"), origin);
  deepEqual(JSON.parse(text), { error: "online_unavailable" });
  assert(!text.includes("internal detail"));
  deepEqual(slots, []);
  equal(records.length, 1, "exactly one health record per request");
  equal(records[0].outcome, "failed");
  equal(records[0].errorClass, "upstream");
});

Deno.test("a request refused before any provider call is observed with zero attempts", async () => {
  const { deps, records } = harness({ verifyJwt: async () => null });
  const response = await handleOnlineIntelligence(request(), deps);

  equal(response.status, 401);
  equal(records.length, 1);
  equal(records[0].outcome, "refused");
  equal(records[0].errorClass, "auth");
  equal(records[0].attempts, 0);
  equal(records[0].providerSlot, "none");
});

Deno.test("a permit that was already used is observed as a refused conflict, not an internal failure", async () => {
  const { deps, records } = harness({
    claimPermit: async () => ({ ok: false, reason: "The generation permit is invalid or was already used." }),
  });

  const response = await handleOnlineIntelligence(request(), deps);

  equal(response.status, 409);
  equal(records[0].outcome, "refused");
  equal(records[0].errorClass, "conflict");
});

Deno.test("a grounded source cannot break out of its markdown link", async () => {
  const { deps } = harness({
    callProvider: async () =>
      answer("Result.", {
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: "https://example.org/reference", title: "Evil\n\n# Injected" } },
            { web: { uri: "https://example.org/a)(b", title: "Parentheses" } },
            { web: { uri: "https://example.org/has space", title: "Whitespace" } },
          ],
        },
      }),
  });

  const text = finalText(await (await handleOnlineIntelligence(request(), deps)).text());

  assert(!/\n# Injected/.test(text), text);
  assert(text.includes("- [Evil # Injected](https://example.org/reference)"), text);
  assert(!text.includes("a)(b"), text);
  assert(!text.includes("has space"), text);
});

Deno.test("typed request fields are refused at the boundary rather than trusted", async () => {
  const { deps, slots } = harness();

  for (const extra of [{ research: "yes" }, { conversationId: 42 }]) {
    const response = await handleOnlineIntelligence(request(body(undefined, extra)), deps);

    equal(response.status, 400);
    deepEqual(await response.json(), { error: "invalid_request" });
  }

  deepEqual(slots, []);
});

Deno.test("an unverified caller is refused before any of a chunked body is read", async () => {
  const { deps, slots } = harness({ verifyJwt: async () => null });
  const chunk = new Uint8Array(mebibyte).fill(97);
  let pulled = 0;

  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      controller.enqueue(chunk);

      if (pulled >= 64) {controller.close();}
    },
  });

  const response = await handleOnlineIntelligence(
    new Request(endpoint, {
      method: "POST",
      headers: { origin, authorization: "Bearer fixture-session", "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit),
    deps,
  );

  equal(response.status, 401);
  assert(pulled <= 1, `the body was read ${pulled} MiB before authentication was checked`);
  deepEqual(slots, []);
});

function registryEntry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "gemini-test-flash",
    provider: "google",
    status: "stable",
    checkedAt: "2026-12-13",
    capabilities: { vision: true, tools: true },
    priority: 0,
    dailyRequestQuota: null,
    keySlot: "secondary",
    enabled: true,
    ...overrides,
  };
}

function modelsFrom(entries: Record<string, unknown>[]) {
  return resolveOnlineModels({ version: ONLINE_MODEL_REGISTRY_VERSION, models: entries }).models;
}

Deno.test("a registry-routed model is called with its own key slot tried first", async () => {
  const calls: Array<{ model: string; slot: string }> = [];

  const { deps } = harness({
    models: async () => modelsFrom([registryEntry()]),
    providerSlots: ["primary", "secondary"],
    callProvider: async ({ model, slot }) => {
      calls.push({ model, slot });

      return answer("I am OCADE.");
    },
  });

  equal((await handleOnlineIntelligence(request(), deps)).status, 200);
  deepEqual(calls, [{ model: "gemini-test-flash", slot: "secondary" }]);
});

Deno.test("a provider whose daily quota is spent is not routed, and no permit is spent on it", async () => {
  const { deps, slots } = harness({
    models: async () => modelsFrom([registryEntry({ dailyRequestQuota: 5 })]),
    providerUsage: async () => ({ google: 5 }),
    claimPermit: async () => {
      throw new Error("a permit must not be claimed for a route nothing can serve");
    },
  });

  const response = await handleOnlineIntelligence(request(), deps);

  equal(response.status, 503);
  deepEqual(await response.json(), { error: "online_unavailable" });
  deepEqual(slots, []);
});

Deno.test("an image is routed only to a vision-capable model", async () => {
  const image = { name: "photo.png", mime: "image/png", sizeBytes: 4, image: "AAAA" };

  const { deps, slots } = harness({
    models: async () => modelsFrom([registryEntry({ capabilities: { vision: false, tools: true } })]),
  });

  const response = await handleOnlineIntelligence(request(body(undefined, { attachments: [image] })), deps);

  equal(response.status, 503);
  deepEqual(slots, []);
});

Deno.test("each routed provider call is counted against its provider", async () => {
  const counted: string[] = [];

  const { deps } = harness({
    models: async () => modelsFrom([registryEntry()]),
    recordProviderCall: async (provider) => {
      counted.push(provider);
    },
  });

  equal((await handleOnlineIntelligence(request(), deps)).status, 200);
  deepEqual(counted, ["google"]);
});
