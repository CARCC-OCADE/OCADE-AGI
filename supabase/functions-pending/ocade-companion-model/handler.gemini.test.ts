/**
 * Deno tests: routing through the google_gemini adapter in the companion handler, managed slot
 * and BYOK. Fetch is stubbed; no network. All keys are obviously fake.
 * Run: cd supabase/functions-pending && deno test ocade-companion-model/handler.gemini.test.ts
 */
import { assert, assertEquals, assertFalse } from "jsr:@std/assert@^1.0.0";

import { createCompanionHandler } from "./handler.ts";

const SB = "https://fake-project.supabase.test";
const USER = "11111111-1111-4111-8111-111111111111";
const DEVICE = "22222222-2222-4222-8222-222222222222";
const BYOK = "FAKE-BYOK-GEMINI-KEY-0001";
const PRIMARY = "FAKE-MANAGED-GEMINI-PRIMARY";
const SECONDARY = "FAKE-MANAGED-GEMINI-SECONDARY";
const MODEL = "gemini-3.5-flash-lite";
const BASE = "https://generativelanguage.googleapis.com";
const URL_ = "https://edge.fake.test/functions/v1/ocade-companion-model/v1/chat/completions";

const MODEL_ROW = {
  id: "row-gemini",
  model_id: MODEL,
  priority: 10,
  ai_providers: {
    id: "prov-gemini",
    slug: "google-gemini",
    wire_format: "google_gemini",
    base_url: BASE,
    key_secret_name: "GEMINI_API_KEY",
    priority: 10,
  },
};

type Upstream = { status: number; body: unknown } | "transport";

const geminiOk = {
  candidates: [{ content: { role: "model", parts: [{ text: "Blue" }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 1 },
  responseId: "r1",
};
const keyInvalid = {
  error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] },
};

interface World {
  upstreamKeys: string[];
  grants: number;
  refunds: number;
  invalidated: number;
  ledger: number;
  limit: number;
  byok: "none" | "live" | "invalid";
  answer: (key: string, n: number) => Upstream;
  logs: string[];
}

function world(over: Partial<World> = {}): World {
  return { upstreamKeys: [], grants: 0, refunds: 0, invalidated: 0, ledger: 0, limit: 1_000_000, byok: "none", answer: () => ({ status: 200, body: geminiOk }), logs: [], ...over };
}

function build(w: World, env: Record<string, string> = { GEMINI_API_KEY_PRIMARY: PRIMARY, GEMINI_API_KEY_SECONDARY: SECONDARY }) {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchStub = (input: string, init?: RequestInit): Promise<Response> => {
    if (input.startsWith(`${SB}/rest/v1/rpc/`)) {
      const name = input.slice(`${SB}/rest/v1/rpc/`.length);

      if (name === "ocade_read_registry_provider_key") {
        return Promise.resolve(json(w.byok === "none" ? [] : [{ key_status: w.byok === "invalid" ? "invalid" : "active", api_key: w.byok === "live" ? BYOK : null }]));
      }
      if (name === "ocade_registry_grant_permit") {
        w.grants++;
        const granted = w.ledger + 100 <= w.limit;

        if (granted) {w.ledger += 100;}

        return Promise.resolve(json([{ is_granted: granted, granted_window_start: "2026-12-09T00:00:00.000Z" }]));
      }
      if (name === "ocade_registry_refund_permit") {
        w.refunds++;
        w.ledger = Math.max(0, w.ledger - 100);

        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (name === "ocade_mark_registry_provider_key_invalid") {
        w.invalidated++;
        w.byok = "invalid";

        return Promise.resolve(json(true));
      }

      return Promise.resolve(json(null));
    }
    if (input.includes("jarvis_devices")) {return Promise.resolve(json([{ id: DEVICE }]));}
    if (input.includes("ai_models")) {return Promise.resolve(json([MODEL_ROW]));}

    assert(input.startsWith(`${BASE}/v1beta/models/${MODEL}:generateContent`), `unexpected url ${input}`);
    const key = (init?.headers as Record<string, string>)["x-goog-api-key"];

    w.upstreamKeys.push(key);
    const a = w.answer(key, w.upstreamKeys.length);

    if (a === "transport") {return Promise.reject(new TypeError("network"));}

    return Promise.resolve(json(a.body, a.status));
  };

  return createCompanionHandler({
    supabaseUrl: SB,
    serviceKey: "sb_secret_FAKE",
    env: (n) => env[n],
    fetch: fetchStub,
    verifyToken: (t) => Promise.resolve(t === "tok" ? USER : null),
    log: (l) => w.logs.push(l),
  });
}

async function ask(handler: (r: Request) => Promise<Response>, extra: Record<string, unknown> = {}) {
  const res = await handler(new Request(URL_, {
    method: "POST",
    headers: { authorization: "Bearer tok", "x-ocade-device-id": DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "FAKE-PROMPT name a colour" }], max_tokens: 64, ...extra }),
  }));
  const body = await res.json();

  return { status: res.status, body, code: body?.error?.code as string | undefined };
}

const sameBody = (status: number, b: unknown): Upstream => ({ status, body: b });

// ---------------- managed slot ----------------

Deno.test("managed: success charges exactly once, no refund, key in x-goog-api-key", async () => {
  const w = world();
  const r = await ask(build(w));

  assertEquals(r.status, 200);
  assertEquals(r.body.choices[0].message.content, "Blue");
  assertEquals([w.grants, w.refunds, w.ledger], [1, 0, 100]);
  assertEquals(w.upstreamKeys, [PRIMARY]);
});

Deno.test("managed: two requests charge twice in total, one each", async () => {
  const w = world();
  const h = build(w);

  await ask(h);
  await ask(h);
  assertEquals([w.grants, w.ledger], [2, 200]);
});

Deno.test("managed: refused first slot (400 API_KEY_INVALID, 401, 403) rotates to the next slot under ONE charge", async () => {
  for (const bad of [sameBody(400, keyInvalid), sameBody(401, {}), sameBody(403, {})]) {
    const w = world({ answer: (k) => (k === PRIMARY ? bad : { status: 200, body: geminiOk }) });
    const r = await ask(build(w));

    assertEquals(r.status, 200);
    assertEquals(w.upstreamKeys, [PRIMARY, SECONDARY]);
    assertEquals([w.grants, w.refunds, w.ledger], [1, 0, 100]);
  }
});

Deno.test("managed: every error path ends with net zero charge", async () => {
  const cases: [string, Upstream, number, string][] = [
    ["all slots refused", sameBody(400, keyInvalid), 503, "provider_unavailable"],
    ["upstream 500", sameBody(500, {}), 503, "provider_unavailable"],
    ["upstream 429", sameBody(429, {}), 429, "provider_quota"],
    ["transport failure", "transport", 503, "provider_unavailable"],
    ["upstream 400 other", sameBody(400, { error: { status: "INVALID_ARGUMENT", message: "bad" } }), 502, "upstream_rejected"],
    ["prompt blocked", sameBody(200, { promptFeedback: { blockReason: "SAFETY" } }), 422, "blocked_by_provider"],
    ["malformed answer", sameBody(200, { candidates: [] }), 502, "malformed_upstream"],
    ["not json", { status: 200, body: "x" } as Upstream, 502, "malformed_upstream"],
  ];

  for (const [name, up, status, code] of cases) {
    const w = world({ answer: () => up });
    const r = await ask(build(w));

    assertEquals([r.status, r.code], [status, code], name);
    assertEquals(w.ledger, 0, `${name}: ledger`);
    assertEquals(w.grants, w.refunds, `${name}: grants == refunds`);
  }
});

Deno.test("managed: exhausted allowance answers 402 and never calls upstream", async () => {
  const w = world({ limit: 0 });
  const r = await ask(build(w));

  assertEquals([r.status, r.code], [402, "allowance_exhausted"]);
  assertEquals(w.upstreamKeys, []);
  assertEquals(w.ledger, 0);
});

Deno.test("managed: stream:true is refused before any charge or upstream call", async () => {
  const w = world();
  const r = await ask(build(w), { stream: true });

  assertEquals([r.status, r.code], [400, "invalid_request"]);
  assertEquals([w.grants, w.refunds, w.upstreamKeys.length], [0, 0, 0]);
});

Deno.test("managed: no company key configured never charges", async () => {
  const w = world();
  const r = await ask(build(w, {}));

  assertEquals(r.status, 503);
  assertEquals([w.grants, w.ledger, w.upstreamKeys.length], [0, 0, 0]);
});

// ---------------- BYOK ----------------

Deno.test("BYOK: success uses the customer key only and never charges", async () => {
  const w = world({ byok: "live" });
  const r = await ask(build(w));

  assertEquals(r.status, 200);
  assertEquals(w.upstreamKeys, [BYOK]);
  assertEquals([w.grants, w.refunds, w.ledger], [0, 0, 0]);
});

Deno.test("BYOK: a refused key (400 API_KEY_INVALID, 401, 403) is BYOK_KEY_REJECTED, marked invalid, no charge, no managed key", async () => {
  for (const bad of [sameBody(400, keyInvalid), sameBody(401, {}), sameBody(403, {})]) {
    const w = world({ byok: "live", answer: () => bad });
    const h = build(w);
    const r = await ask(h);

    assertEquals([r.status, r.code], [401, "BYOK_KEY_REJECTED"]);
    assertEquals(w.upstreamKeys, [BYOK]);
    assertEquals([w.invalidated, w.grants, w.refunds, w.ledger], [1, 0, 0, 0]);

    // The next request answers from the stored mark, with no provider call at all.
    const again = await ask(h);

    assertEquals([again.status, again.code], [401, "BYOK_KEY_REJECTED"]);
    assertEquals(w.upstreamKeys.length, 1);
    assertEquals([w.grants, w.ledger], [0, 0]);
  }
});

Deno.test("BYOK: a key already marked invalid answers BYOK_KEY_REJECTED with no upstream call", async () => {
  const w = world({ byok: "invalid" });
  const r = await ask(build(w));

  assertEquals([r.status, r.code], [401, "BYOK_KEY_REJECTED"]);
  assertEquals([w.upstreamKeys.length, w.grants, w.invalidated], [0, 0, 0]);
});

Deno.test("BYOK: provider failures never fall back to a managed key and never charge", async () => {
  const cases: [Upstream, number, string][] = [
    [sameBody(429, {}), 429, "BYOK_PROVIDER_QUOTA"],
    [sameBody(500, {}), 503, "BYOK_PROVIDER_UNAVAILABLE"],
    ["transport", 503, "BYOK_PROVIDER_UNAVAILABLE"],
    [sameBody(200, { candidates: [] }), 503, "BYOK_PROVIDER_UNAVAILABLE"],
    [sameBody(400, { error: { status: "INVALID_ARGUMENT" } }), 502, "upstream_rejected"],
  ];

  for (const [up, status, code] of cases) {
    const w = world({ byok: "live", answer: () => up });
    const r = await ask(build(w));

    assertEquals([r.status, r.code], [status, code]);
    assertEquals(w.upstreamKeys, [BYOK]);
    assertEquals([w.grants, w.refunds, w.ledger, w.invalidated], [0, 0, 0, 0]);
  }
});

Deno.test("BYOK: stream:true is refused with no upstream call and no charge", async () => {
  const w = world({ byok: "live" });
  const r = await ask(build(w), { stream: true });

  assertEquals(r.status, 400);
  assertEquals([w.upstreamKeys.length, w.grants], [0, 0]);
});

Deno.test("no key value reaches a log line or a response body", async () => {
  const w = world({ byok: "live", answer: () => sameBody(400, keyInvalid) });
  const r = await ask(build(w));
  const text = JSON.stringify(r.body) + w.logs.join("\n");

  for (const secret of [BYOK, PRIMARY, SECONDARY]) {assertFalse(text.includes(secret));}
});
