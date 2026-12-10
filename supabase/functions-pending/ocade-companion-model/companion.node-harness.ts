/**
 * Node harness for the companion model handler. Run with:
 *   node --test supabase/functions-pending/ocade-companion-model/companion.node-harness.ts
 *
 * Deno is not used. The handler is imported directly with a fake Auth check, a fake PostgREST
 * (service RPCs and table reads), and a fake fetch that serves both the Supabase URL and the
 * upstream providers. Every outbound call and every log line is recorded so tests can prove
 * where each secret went. All key values are obviously fake strings.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { createCompanionHandler, type CompanionDeps } from "./handler.ts";

// ---------------------------------------------------------------------------
// Fixtures. Every secret here is an obviously fake placeholder.
// ---------------------------------------------------------------------------

const SUPABASE_URL = "https://fake-project.supabase.test";
const SERVICE_KEY = "sb_secret_FAKE-SERVICE-KEY-NOT-REAL-0001";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const DEVICE_ID = "22222222-2222-4222-8222-222222222222";
const ACCESS_TOKEN = "FAKE-ACCESS-TOKEN-0001";
const BYOK_KEY = "FAKE-BYOK-CUSTOMER-KEY-0001";
const MANAGED_A_PRIMARY = "FAKE-MANAGED-A-PRIMARY-0001";
const MANAGED_A_SECONDARY = "FAKE-MANAGED-A-SECONDARY-0001";
const MANAGED_B_PRIMARY = "FAKE-MANAGED-B-PRIMARY-0001";

const PROVIDER_A_HOST = "https://provider-a.fake.test/v1";
const PROVIDER_B_HOST = "https://provider-b.fake.test/v1";

const ENDPOINT = "https://edge.fake.test/functions/v1/ocade-companion-model/v1/chat/completions";

const SECRETS_UNDER_TEST = [SERVICE_KEY, ACCESS_TOKEN, BYOK_KEY, MANAGED_A_PRIMARY, MANAGED_A_SECONDARY, MANAGED_B_PRIMARY];

function providerRow(id: string, slug: string, baseUrl: string, secretName: string, priority: number, modelId: string, modelPriority: number) {
  return {
    id: `row-${modelId}`,
    model_id: modelId,
    priority: modelPriority,
    ai_providers: { id, slug, wire_format: "openai_compatible", base_url: baseUrl, key_secret_name: secretName, priority },
  };
}

const MODELS = [
  providerRow("prov-a", "provider-a", PROVIDER_A_HOST, "FAKE_PROVIDER_A", 10, "model-a", 10),
  providerRow("prov-b", "provider-b", PROVIDER_B_HOST, "FAKE_PROVIDER_B", 5, "model-b", 5),
];

const ENV: Record<string, string> = {
  FAKE_PROVIDER_A_PRIMARY: MANAGED_A_PRIMARY,
  FAKE_PROVIDER_A_SECONDARY: MANAGED_A_SECONDARY,
  FAKE_PROVIDER_B_PRIMARY: MANAGED_B_PRIMARY,
};

const CHAT_BODY = { messages: [{ role: "user", content: "FAKE-PROMPT-TEXT-0001 name a colour" }] };

function okCompletion(model: string): Record<string, unknown> {
  return {
    id: "chatcmpl-fake-1",
    object: "chat.completion",
    model,
    choices: [{ index: 0, message: { role: "assistant", content: "Blue" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
  };
}

// ---------------------------------------------------------------------------
// Fake world: Supabase (PostgREST + Auth) and upstream providers.
// ---------------------------------------------------------------------------

interface Recorded {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string;
}

interface Upstream {
  readonly status: number;
  readonly body: unknown;
}

interface World {
  readonly calls: Recorded[];
  readonly logs: string[];
  /** One handler per service RPC name. An unknown name answers null. */
  rpc: Record<string, (body: Record<string, unknown>) => unknown>;
  /** Customer keys in the registry, by provider id. */
  byok: Record<string, string>;
  /** Provider ids whose customer key the registry has marked invalid. */
  byokInvalid: Set<string>;
  /** Provider ids passed to the mark-invalid RPC, in order. */
  invalidated: string[];
  /** Usage ledger, keyed by user, model row and window, as the SQL keeps it. */
  ledger: Record<string, number>;
  /** Per-model cap in hundredths of a use, by model row id. Absent means no cap. */
  limits: Record<string, number>;
  /** Users the deployed ocade_account_unlimited lists. The grant RPC reads this itself. */
  unlimitedUsers: Set<string>;
  /** RPC names that fail with a 500 from PostgREST. */
  rpcFailures: Set<string>;
  models: unknown[];
  devices: unknown[];
  /** Answers one upstream attempt by URL and key. Returns "transport" to simulate a network failure. */
  upstream: (url: string, key: string) => Upstream | "transport";
  env: Record<string, string>;
}

/**
 * Mirrors ocade_registry_grant_permit: one call reads the account's unlimited flag, checks the
 * window and charges it, never past the limit. It refuses an argument the SQL does not take.
 */
function grantPermit(world: World, body: Record<string, unknown>): unknown {
  assert.deepEqual(Object.keys(body).sort(), ["p_cost_hundredths", "p_model_id", "p_user_id"]);
  const modelId = String(body.p_model_id);
  const cost = Number(body.p_cost_hundredths);
  const limit = world.unlimitedUsers.has(String(body.p_user_id)) ? null : world.limits[modelId] ?? null;
  const key = ledgerKey(body);
  const used = world.ledger[key] ?? 0;

  if (limit !== null && (cost > limit || used + cost > limit)) {
    return [{ is_granted: false, granted_window_start: WINDOW_START }];
  }

  world.ledger[key] = used + cost;

  return [{ is_granted: true, granted_window_start: WINDOW_START }];
}

/** Mirrors ocade_registry_refund_permit: gives back a charge for a request that did not succeed. */
function refundPermit(world: World, body: Record<string, unknown>): unknown {
  const key = ledgerKey(body);
  world.ledger[key] = Math.max(0, (world.ledger[key] ?? 0) - Number(body.p_cost_hundredths));

  return null;
}

const WINDOW_START = "2026-12-09T00:00:00.000Z";

function ledgerKey(body: Record<string, unknown>): string {
  return `${body.p_user_id}|${body.p_model_id}`;
}

function newWorld(): World {
  const world: World = {
    calls: [],
    logs: [],
    rpc: {
      ocade_read_provider_key: () => null,
      ocade_read_registry_provider_key: (body) => {
        const id = String(body.p_provider_id);

        if (world.byokInvalid.has(id)) {return [{ key_status: "invalid", api_key: null }];}

        const key = world.byok[id];

        return key === undefined ? [] : [{ key_status: "active", api_key: key }];
      },
      ocade_mark_registry_provider_key_invalid: (body) => {
        world.invalidated.push(String(body.p_provider_id));
        world.byokInvalid.add(String(body.p_provider_id));

        return true;
      },
      ocade_registry_grant_permit: (body) => grantPermit(world, body),
      ocade_registry_refund_permit: (body) => refundPermit(world, body),
    },
    byok: {},
    byokInvalid: new Set(),
    invalidated: [],
    ledger: {},
    limits: { "row-model-a": 10_000, "row-model-b": 10_000 },
    unlimitedUsers: new Set(),
    rpcFailures: new Set(),
    models: MODELS,
    devices: [{ id: DEVICE_ID }],
    upstream: (url) => ({ status: 200, body: okCompletion(url.includes("provider-a") ? "model-a" : "model-b") }),
    env: { ...ENV },
  };

  return world;
}

function headersOf(init: RequestInit | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
}

function fakeFetch(world: World): (input: string, init?: RequestInit) => Promise<Response> {
  return async (input, init) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    world.calls.push({ url: input, method, headers: headersOf(init), body });

    if (input.startsWith(`${SUPABASE_URL}/rest/v1/rpc/`)) {
      const name = input.slice(`${SUPABASE_URL}/rest/v1/rpc/`.length);

      if (world.rpcFailures.has(name)) {return new Response("internal", { status: 500 });}

      const handler = world.rpc[name];

      return Response.json(handler ? handler(JSON.parse(body)) : null);
    }

    if (input.startsWith(`${SUPABASE_URL}/rest/v1/jarvis_devices`)) {return Response.json(world.devices);}

    if (input.startsWith(`${SUPABASE_URL}/rest/v1/ai_models`)) {return Response.json(world.models);}

    const key = String(headersOf(init)["authorization"] ?? headersOf(init)["x-goog-api-key"] ?? headersOf(init)["x-api-key"] ?? "")
      .replace(/^Bearer /, "");
    const answer = world.upstream(input, key);

    if (answer === "transport") {throw new TypeError("fake network failure");}

    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
  };
}

function makeHandler(world: World, overrides: Partial<CompanionDeps> = {}) {
  const deps: CompanionDeps = {
    supabaseUrl: SUPABASE_URL,
    serviceKey: SERVICE_KEY,
    env: (name) => world.env[name],
    fetch: fakeFetch(world),
    verifyToken: async (token) => (token === ACCESS_TOKEN ? USER_ID : null),
    log: (line) => world.logs.push(line),
    ...overrides,
  };

  return createCompanionHandler(deps);
}

function chatRequest(opts: { token?: string | null; device?: string | null; body?: unknown } = {}): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const token = opts.token === undefined ? ACCESS_TOKEN : opts.token;
  const device = opts.device === undefined ? DEVICE_ID : opts.device;

  if (token !== null) {headers.authorization = `Bearer ${token}`;}
  if (device !== null) {headers["x-ocade-device-id"] = device;}

  return new Request(ENDPOINT, { method: "POST", headers, body: JSON.stringify(opts.body ?? CHAT_BODY) });
}

/** Everything a client or a log could see: the response body, every log line and every outbound body. */
function allVisibleText(world: World, responseText: string): string {
  return [responseText, ...world.logs, ...world.calls.map((c) => `${c.url} ${c.body}`)].join("\n");
}

function rpcCalls(world: World, name: string): Recorded[] {
  return world.calls.filter((c) => c.url === `${SUPABASE_URL}/rest/v1/rpc/${name}`);
}

function upstreamCalls(world: World): Recorded[] {
  return world.calls.filter((c) => c.url.startsWith("https://provider-"));
}

/** The provider key of each upstream attempt, in order, with any Bearer prefix removed. */
function keysSentUpstream(world: World): string[] {
  return upstreamCalls(world).map((c) =>
    (c.headers.authorization ?? c.headers["x-goog-api-key"] ?? c.headers["x-api-key"] ?? "").replace(/^Bearer /, "")
  );
}

// Capture any console output too, so a stray console line cannot hide a leak.
const consoleLines: string[] = [];
for (const method of ["log", "info", "warn", "error", "debug"] as const) {
  const original = console[method].bind(console);
  console[method] = (...args: unknown[]) => {
    consoleLines.push(args.map(String).join(" "));
    original(...args);
  };
}

// ---------------------------------------------------------------------------
// Tests: behaviour that the deployed companion already has.
// ---------------------------------------------------------------------------

describe("companion chat completions: current behaviour", () => {
  test("a request without a bearer token is refused before any lookup", async () => {
    const world = newWorld();
    const response = await makeHandler(world)(chatRequest({ token: null }));

    assert.equal(response.status, 401);
    assert.equal(world.calls.length, 0);
  });

  test("a revoked or foreign device is refused with 403", async () => {
    const world = newWorld();
    world.devices = [];
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "device_revoked");
  });

  test("a managed request is answered in chat completion shape with the managed key", async () => {
    const world = newWorld();
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.object, "chat.completion");
    assert.equal(body.choices[0].message.content, "Blue");
    assert.deepEqual(keysSentUpstream(world), [MANAGED_A_PRIMARY]);
  });

  test("upstream 429 on a provider moves to the next provider and never rotates to the second key", async () => {
    const world = newWorld();
    world.upstream = (url) => (url.includes("provider-a") ? { status: 429, body: { error: "quota" } } : { status: 200, body: okCompletion("model-b") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.deepEqual(keysSentUpstream(world), [MANAGED_A_PRIMARY, MANAGED_B_PRIMARY]);
  });

  test("upstream 5xx on a provider moves to the next provider", async () => {
    const world = newWorld();
    world.upstream = (url) => (url.includes("provider-a") ? { status: 503, body: { error: "busy" } } : { status: 200, body: okCompletion("model-b") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.deepEqual(keysSentUpstream(world), [MANAGED_A_PRIMARY, MANAGED_B_PRIMARY]);
  });

  test("upstream 401 rotates to the next key slot of the same provider", async () => {
    const world = newWorld();
    world.upstream = (url, key) => (key === MANAGED_A_PRIMARY ? { status: 401, body: { error: "bad key" } } : { status: 200, body: okCompletion("model-a") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.deepEqual(keysSentUpstream(world), [MANAGED_A_PRIMARY, MANAGED_A_SECONDARY]);
  });

  test("no managed secret, service key or access token appears in a response, a log, or an outbound body", async () => {
    const world = newWorld();
    world.upstream = (url, key) => (key === MANAGED_A_PRIMARY ? { status: 401, body: { error: "bad key" } } : { status: 200, body: okCompletion("model-a") });
    const response = await makeHandler(world)(chatRequest());
    const visible = allVisibleText(world, await response.text());

    for (const secret of SECRETS_UNDER_TEST) {
      assert.equal(visible.includes(secret), false, `secret leaked into a visible surface`);
    }
    assert.equal(consoleLines.some((line) => SECRETS_UNDER_TEST.some((s) => line.includes(s))), false);
  });

  test("the service key never travels to an upstream provider", async () => {
    const world = newWorld();
    await makeHandler(world)(chatRequest());

    for (const call of upstreamCalls(world)) {
      assert.equal(JSON.stringify(call).includes(SERVICE_KEY), false);
    }
  });

  test("a wrong method or path is refused without touching Supabase", async () => {
    const world = newWorld();
    const handler = makeHandler(world);

    assert.equal((await handler(new Request(ENDPOINT, { method: "GET" }))).status, 405);
    assert.equal((await handler(new Request("https://edge.fake.test/functions/v1/ocade-companion-model/v1/other", { method: "POST" }))).status, 404);
    assert.equal(world.calls.length, 0);
  });
});

// ---------------------------------------------------------------------------
// Model listing: GET /v1/models returns ids only.
// ---------------------------------------------------------------------------

const MODELS_ENDPOINT = "https://edge.fake.test/functions/v1/ocade-companion-model/v1/models";

function modelsRequest(opts: { token?: string | null; method?: string } = {}): Request {
  const token = opts.token === undefined ? ACCESS_TOKEN : opts.token;
  const headers: Record<string, string> = { "x-ocade-device-id": DEVICE_ID };

  if (token !== null) {headers.authorization = `Bearer ${token}`;}

  return new Request(MODELS_ENDPOINT, { method: opts.method ?? "GET", headers });
}

describe("model listing: GET /v1/models", () => {
  test("requires a signed-in device", async () => {
    const response = await makeHandler(newWorld())(modelsRequest({ token: null }));

    assert.equal(response.status, 401);
  });

  test("lists the active model ids in list shape and reveals no routing detail", async () => {
    const world = newWorld();
    const response = await makeHandler(world)(modelsRequest());
    const text = await response.text();

    assert.equal(response.status, 200);
    const body = JSON.parse(text);
    assert.equal(body.object, "list");
    assert.deepEqual(body.data.map((m: { id: string }) => m.id), ["model-a", "model-b"]);
    assert.ok(body.data.every((m: { object: string; owned_by: string }) => m.object === "model" && m.owned_by === "ocade"));

    for (const leak of ["fake.test", "FAKE_PROVIDER", "key_secret_name", "base_url", "usage_limit", "priority", "provider-a", "provider-b"]) {
      assert.equal(text.includes(leak), false, `${leak} must not be listed`);
    }
  });

  test("POST to the models route is refused", async () => {
    const response = await makeHandler(newWorld())(modelsRequest({ method: "POST" }));

    assert.equal(response.status, 405);
  });
});

// ---------------------------------------------------------------------------
// Customer keys (BYOK): the registry's ai_provider_keys row for the requested provider.
// Precedence per provider: customer key, then that provider's managed slots.
// ---------------------------------------------------------------------------

const PROVIDER_A_ID = "prov-a";
const PROVIDER_B_ID = "prov-b";

function callsTo(world: World, hostPrefix: string): Recorded[] {
  return upstreamCalls(world).filter((c) => c.url.startsWith(hostPrefix));
}

describe("customer keys (BYOK) from the registry", () => {
  test("a customer key for provider A is used for A and no managed key is spent", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.deepEqual(keysSentUpstream(world), [BYOK_KEY]);
    assert.equal(callsTo(world, PROVIDER_A_HOST).length, 1);
  });

  test("a customer key for provider B does not change provider A's managed route", async () => {
    const world = newWorld();
    world.byok[PROVIDER_B_ID] = BYOK_KEY;
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.deepEqual(keysSentUpstream(world), [MANAGED_A_PRIMARY]);
  });

  test("a failed key read fails closed: 503 and no upstream call", async () => {
    const world = newWorld();
    world.rpcFailures.add("ocade_read_registry_provider_key");
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 503);
    assert.equal(upstreamCalls(world).length, 0);
  });

  test("the customer key appears in no response, log, console line or Supabase request body", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = (url, key) => (key === BYOK_KEY ? { status: 401, body: { error: `echo ${BYOK_KEY}` } } : { status: 200, body: okCompletion("model-a") });
    const response = await makeHandler(world)(chatRequest());
    const visible = allVisibleText(world, await response.text());
    const supabaseBodies = world.calls.filter((c) => c.url.startsWith(SUPABASE_URL)).map((c) => c.body).join("\n");

    assert.equal(visible.includes(BYOK_KEY), false);
    assert.equal(supabaseBodies.includes(BYOK_KEY), false);
    assert.equal(consoleLines.some((line) => line.includes(BYOK_KEY)), false);
  });
});

// ---------------------------------------------------------------------------
// Commercial allowance: one permit per managed request per candidate, charged on success,
// refunded on any other outcome. A customer-key success is never charged here.
// ---------------------------------------------------------------------------

const A_LEDGER = `${USER_ID}|row-model-a`;
const B_LEDGER = `${USER_ID}|row-model-b`;

describe("commercial allowance: permit and charge", () => {
  test("a successful managed request is charged one use on the model it used", async () => {
    const world = newWorld();
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.equal(world.ledger[A_LEDGER], 100);
    assert.equal(rpcCalls(world, "ocade_registry_refund_permit").length, 0);
  });

  test("the permit asks for one use (100 hundredths), and names no limit and no enforcement flag", async () => {
    const world = newWorld();
    await makeHandler(world)(chatRequest());
    const [grant] = rpcCalls(world, "ocade_registry_grant_permit");

    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 1);
    assert.deepEqual(Object.keys(JSON.parse(grant.body)).sort(), ["p_cost_hundredths", "p_model_id", "p_user_id"]);
    assert.equal(JSON.parse(grant.body).p_cost_hundredths, 100);
  });

  test("a served managed request makes exactly one allowance RPC call: the grant, nothing before it", async () => {
    const world = newWorld();
    const response = await makeHandler(world)(chatRequest());
    const rpcNames = world.calls
      .filter((c) => c.url.startsWith(`${SUPABASE_URL}/rest/v1/rpc/`))
      .map((c) => c.url.slice(`${SUPABASE_URL}/rest/v1/rpc/`.length))
      .filter((name) => name !== "ocade_read_registry_provider_key");

    assert.equal(response.status, 200);
    assert.deepEqual(rpcNames, ["ocade_registry_grant_permit"]);
  });

  test("the grant is called before the managed key is sent upstream", async () => {
    const world = newWorld();
    await makeHandler(world)(chatRequest());
    const grantAt = world.calls.findIndex((c) => c.url.endsWith("/rpc/ocade_registry_grant_permit"));
    const upstreamAt = world.calls.findIndex((c) => c.url.startsWith("https://provider-"));

    assert.ok(grantAt >= 0 && upstreamAt > grantAt);
  });

  test("two key slots for one request are one permit, one charge", async () => {
    const world = newWorld();
    world.upstream = (url, key) => (key === MANAGED_A_PRIMARY ? { status: 401, body: { error: "bad key" } } : { status: 200, body: okCompletion("model-a") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 1);
    assert.equal(world.ledger[A_LEDGER], 100);
  });

  test("the request that would cross the limit is refused; the last allowed one is served", async () => {
    const world = newWorld();
    world.limits["row-model-a"] = 200;
    world.limits["row-model-b"] = 0;
    const handler = makeHandler(world);

    assert.equal((await handler(chatRequest())).status, 200);
    assert.equal((await handler(chatRequest())).status, 200);
    const third = await handler(chatRequest());

    assert.equal(third.status, 402);
    assert.equal((await third.json()).error.code, "allowance_exhausted");
    assert.equal(world.ledger[A_LEDGER], 200);
    assert.equal(upstreamCalls(world).length, 2);
  });

  test("an exhausted allowance answers 402 before any managed key is spent", async () => {
    const world = newWorld();
    world.limits["row-model-a"] = 100;
    world.limits["row-model-b"] = 100;
    world.ledger[A_LEDGER] = 100;
    world.ledger[B_LEDGER] = 100;
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 402);
    assert.equal((await response.json()).error.code, "allowance_exhausted");
    assert.equal(upstreamCalls(world).length, 0);
  });

  test("when every provider fails upstream, every charge is refunded and the ledger returns to zero", async () => {
    const world = newWorld();
    world.upstream = () => ({ status: 500, body: { error: "down" } });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 503);
    assert.equal(world.ledger[A_LEDGER], 0);
    assert.equal(world.ledger[B_LEDGER], 0);
    assert.equal(rpcCalls(world, "ocade_registry_refund_permit").length, 2);
  });

  test("a malformed answer is not a success: it is refunded", async () => {
    const world = newWorld();
    world.upstream = () => ({ status: 200, body: { unexpected: true } });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 502);
    assert.equal(world.ledger[A_LEDGER], 0);
    assert.equal(rpcCalls(world, "ocade_registry_refund_permit").length, 1);
  });

  test("a managed 429 that moves to the next provider charges only the provider that serves", async () => {
    const world = newWorld();
    world.upstream = (url) => (url.includes("provider-a") ? { status: 429, body: { error: "quota" } } : { status: 200, body: okCompletion("model-b") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.equal(world.ledger[A_LEDGER], 0);
    assert.equal(world.ledger[B_LEDGER], 100);
    assert.equal(rpcCalls(world, "ocade_registry_refund_permit").length, 1);
  });

  test("a customer-key success is not charged to the managed allowance", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 0);
    assert.deepEqual(world.ledger, {});
  });

  test("an account flagged unlimited is served past its cap, and the ledger still records the use", async () => {
    const world = newWorld();
    world.unlimitedUsers.add(USER_ID);
    world.limits["row-model-a"] = 100;
    world.ledger[A_LEDGER] = 100;
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 200);
    assert.equal(world.ledger[A_LEDGER], 200);
    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 1);
  });

  test("a failed permit RPC fails closed: 503 and no managed upstream call", async () => {
    const world = newWorld();
    world.rpcFailures.add("ocade_registry_grant_permit");
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 503);
    assert.equal(upstreamCalls(world).length, 0);
  });
});

// ---------------------------------------------------------------------------
// BYOK isolation: a request that has a customer key for a provider is served by that key
// alone. A refusal, a quota, an outage or an invalid key ends the request with a stable code.
// No managed company key is ever spent on it, on that provider or on another one.
// ---------------------------------------------------------------------------

describe("BYOK isolation: no managed fallback for a request that has a customer key", () => {
  test("a refused customer key answers 401 BYOK_KEY_REJECTED and no managed key is called", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = (url, key) => (key === BYOK_KEY ? { status: 401, body: { error: "bad key" } } : { status: 200, body: okCompletion("model-a") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "BYOK_KEY_REJECTED");
    assert.deepEqual(keysSentUpstream(world), [BYOK_KEY]);
    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 0);
  });

  test("a refused customer key is marked invalid for that user and provider", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = () => ({ status: 401, body: { error: "bad key" } });
    await makeHandler(world)(chatRequest());
    const [mark] = rpcCalls(world, "ocade_mark_registry_provider_key_invalid");

    assert.deepEqual(world.invalidated, [PROVIDER_A_ID]);
    assert.equal(JSON.parse(mark.body).p_user_id, USER_ID);
  });

  test("an invalid customer key blocks the request without any provider call, even with managed providers available", async () => {
    const world = newWorld();
    world.byokInvalid.add(PROVIDER_A_ID);
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 401);
    assert.equal((await response.json()).error.code, "BYOK_KEY_REJECTED");
    assert.equal(upstreamCalls(world).length, 0);
    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 0);
  });

  test("a customer-key 5xx is terminal: 503 BYOK_PROVIDER_UNAVAILABLE, no managed call, key not invalidated", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = (url) => (url.includes("provider-a") ? { status: 500, body: { error: "down" } } : { status: 200, body: okCompletion("model-b") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "BYOK_PROVIDER_UNAVAILABLE");
    assert.deepEqual(keysSentUpstream(world), [BYOK_KEY]);
    assert.equal(callsTo(world, PROVIDER_B_HOST).length, 0);
    assert.deepEqual(world.invalidated, []);
  });

  test("a customer-key 429 is terminal: 429 BYOK_PROVIDER_QUOTA, no managed call", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = (url) => (url.includes("provider-a") ? { status: 429, body: { error: "quota" } } : { status: 200, body: okCompletion("model-b") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 429);
    assert.equal((await response.json()).error.code, "BYOK_PROVIDER_QUOTA");
    assert.deepEqual(keysSentUpstream(world), [BYOK_KEY]);
    assert.equal(callsTo(world, PROVIDER_B_HOST).length, 0);
  });

  test("a customer-key transport failure is terminal: 503 BYOK_PROVIDER_UNAVAILABLE, no managed call", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = (url) => (url.includes("provider-a") ? "transport" : { status: 200, body: okCompletion("model-b") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "BYOK_PROVIDER_UNAVAILABLE");
    assert.deepEqual(keysSentUpstream(world), [BYOK_KEY]);
    assert.equal(callsTo(world, PROVIDER_B_HOST).length, 0);
  });

  test("a customer-key 200 that is not a usable answer is terminal: 503 BYOK_PROVIDER_UNAVAILABLE, no managed call", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = (url) => (url.includes("provider-a") ? { status: 200, body: { unexpected: true } } : { status: 200, body: okCompletion("model-b") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, "BYOK_PROVIDER_UNAVAILABLE");
    assert.deepEqual(keysSentUpstream(world), [BYOK_KEY]);
    assert.equal(callsTo(world, PROVIDER_B_HOST).length, 0);
    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 0);
  });

  test("a failed mark-invalid write fails closed: 503, and no managed call", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.rpcFailures.add("ocade_mark_registry_provider_key_invalid");
    world.upstream = (url, key) => (key === BYOK_KEY ? { status: 401, body: { error: "bad key" } } : { status: 200, body: okCompletion("model-a") });
    const response = await makeHandler(world)(chatRequest());

    assert.equal(response.status, 503);
    assert.deepEqual(keysSentUpstream(world), [BYOK_KEY]);
    assert.equal(callsTo(world, PROVIDER_B_HOST).length, 0);
  });

  test("a customer-key refusal or failure is never charged to the managed allowance", async () => {
    const world = newWorld();
    world.byok[PROVIDER_A_ID] = BYOK_KEY;
    world.upstream = () => ({ status: 401, body: { error: "bad key" } });
    await makeHandler(world)(chatRequest());

    assert.equal(rpcCalls(world, "ocade_registry_grant_permit").length, 0);
    assert.deepEqual(world.ledger, {});
  });
});
