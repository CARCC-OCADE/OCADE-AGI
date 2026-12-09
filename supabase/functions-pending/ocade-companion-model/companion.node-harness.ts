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
    id: `model-${modelId}`,
    model_id: modelId,
    priority: modelPriority,
    usage_limit_hundredths: null,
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
  rpcResults: Record<string, unknown>;
  rpcFailures: Set<string>;
  models: unknown[];
  devices: unknown[];
  /** Answers one upstream attempt by URL and key. Returns "transport" to simulate a network failure. */
  upstream: (url: string, key: string) => Upstream | "transport";
  env: Record<string, string>;
}

function newWorld(): World {
  return {
    calls: [],
    logs: [],
    rpcResults: { ocade_read_provider_key: null, ocade_account_unlimited: [] },
    rpcFailures: new Set(),
    models: MODELS,
    devices: [{ id: DEVICE_ID }],
    upstream: (url) => ({ status: 200, body: okCompletion(url.includes("provider-a") ? "model-a" : "model-b") }),
    env: { ...ENV },
  };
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

      return Response.json(world.rpcResults[name] ?? null);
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
