import { assertEquals, assertStringIncludes } from "jsr:@std/assert@^1.0.0";

import { type CompanionEnvironment, handleCompanion } from "./handler.ts";

const USER = "1f2e3d4c-5b6a-4978-8a9b-0c1d2e3f4a5b";
const DEVICE = "9b1d2c3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const URL_CHAT = "https://example.test/functions/v1/ocade-companion-model/v1/chat/completions";
// base_url is the API root; the Gemini path (/v1beta/models/...) is appended by the adapter.
const GOOGLE = "https://generativelanguage.googleapis.com";
const OPENAI = "https://api.openai.com/v1";

interface Route {
  readonly id: string;
  readonly model_id: string;
  readonly usage_limit_hundredths: number | null;
  readonly wire_format: string;
  readonly base_url: string;
  readonly key_secret_name: string;
}

interface FakeOptions {
  routes?: Route[];
  secrets?: Record<string, string>;
  customerKey?: string | null;
  unlimited?: boolean;
  usedHundredths?: number;
  reservedHundredths?: number;
  /** How many permits the account can hold at once, granted atomically as the database does. */
  permitCap?: number;
  upstream?: (url: string, init: RequestInit) => Promise<Response>;
}

function row(route: Route) {
  return {
    id: route.id,
    model_id: route.model_id,
    priority: 1,
    usage_limit_hundredths: route.usage_limit_hundredths,
    ai_providers: {
      id: `provider-${route.key_secret_name}`,
      slug: route.key_secret_name.toLowerCase(),
      wire_format: route.wire_format,
      base_url: route.base_url,
      key_secret_name: route.key_secret_name,
      priority: 1,
    },
  };
}

/** A fake environment. `calls` records every side effect so a test can assert none happened. */
function fake(options: FakeOptions = {}) {
  const calls = {
    upstream: [] as Array<{ url: string; init: RequestInit }>,
    rpc: [] as string[],
    logs: [] as Record<string, string | number>[],
    permits: { acquired: [] as string[], finalized: [] as string[], released: [] as string[] },
  };
  const routes = options.routes ?? [];
  let held = 0;
  const env: CompanionEnvironment = {
    async verifyToken(token) {
      return token === "good" ? USER : null;
    },
    async serviceGet(pathAndQuery) {
      if (pathAndQuery.startsWith("jarvis_devices")) {return [{ id: DEVICE }];}

      return routes.map(row);
    },
    async serviceRpc(name, body) {
      calls.rpc.push(name);

      if (name === "ocade_read_provider_key") {return options.customerKey ?? null;}

      if (name === "ocade_account_unlimited") {return options.unlimited ? [{ ok: true }] : [];}

      if (name === "ocade_read_commercial_usage") {
        return [{
          window_kind: "session",
          used_hundredths: options.usedHundredths ?? 0,
          reserved_hundredths: options.reservedHundredths ?? 0,
        }];
      }

      if (name === "ocade_acquire_generation_permit") {
        const key = String(body.p_idempotency_key);

        if (held >= (options.permitCap ?? 100)) {
          return [{ permit_id: null, outcome: "session_exhausted", reserved_hundredths: 0 }];
        }
        held += 1;
        calls.permits.acquired.push(key);

        return [{ permit_id: key, outcome: "granted", reserved_hundredths: 100 }];
      }

      if (name === "ocade_finalize_generation_permit") {
        // A settled permit stays counted against the account: its cost is now usage, not a reservation.
        calls.permits.finalized.push(String(body.p_idempotency_key));

        return [{ charged_hundredths: 100, outcome: "succeeded" }];
      }

      if (name === "ocade_release_generation_permit") {
        calls.permits.released.push(String(body.p_idempotency_key));
        held = Math.max(0, held - 1);

        return true;
      }

      throw new Error(`unexpected rpc ${name}`);
    },
    secret(name) {
      return options.secrets?.[name] ?? "";
    },
    async upstream(url, init) {
      calls.upstream.push({ url, init });

      return options.upstream ? options.upstream(url, init) : Response.json(openAiAnswer(), { status: 200 });
    },
    log(fields) {
      calls.logs.push(fields);
    },
  };

  return { env, calls };
}

function openAiAnswer(content = "Hello") {
  return {
    id: "chatcmpl-1",
    object: "chat.completion",
    model: "m",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
  };
}

function chatRequest(init: { token?: string | null; device?: string | null; body?: unknown } = {}): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };

  if (init.token !== null) {headers.authorization = `Bearer ${init.token ?? "good"}`;}

  if (init.device !== null) {headers["x-ocade-device-id"] = init.device ?? DEVICE;}

  return new Request(URL_CHAT, {
    method: "POST",
    headers,
    body: JSON.stringify(init.body ?? { messages: [{ role: "user", content: "Hi" }] }),
  });
}

const COMPANY_ROUTE: Route = {
  id: "route-openai",
  model_id: "gpt-test",
  usage_limit_hundredths: 10_000,
  wire_format: "openai_compatible",
  base_url: OPENAI,
  key_secret_name: "OPENAI_KEY",
};

Deno.test("a wrong path is 404 and a non-POST is 405, before any lookup", async () => {
  const { env, calls } = fake();
  const wrongPath = await handleCompanion(new Request("https://example.test/other"), env);

  assertEquals(wrongPath.status, 404);

  const wrongMethod = await handleCompanion(new Request(URL_CHAT, { method: "GET" }), env);

  assertEquals(wrongMethod.status, 405);
  assertEquals(calls.upstream.length, 0);
});

Deno.test("a missing or refused bearer is 401 and never reaches a provider", async () => {
  const { env, calls } = fake({ routes: [COMPANY_ROUTE], secrets: { OPENAI_KEY_PRIMARY: "k" } });

  assertEquals((await handleCompanion(chatRequest({ token: null }), env)).status, 401);
  assertEquals((await handleCompanion(chatRequest({ token: "bad" }), env)).status, 401);
  assertEquals(calls.upstream.length, 0);
});

Deno.test("a company request with a registered device is answered from the provider's whitelisted shape", async () => {
  const { env, calls } = fake({ routes: [COMPANY_ROUTE], secrets: { OPENAI_KEY_PRIMARY: "company-key" } });
  const response = await handleCompanion(chatRequest(), env);

  assertEquals(response.status, 200);
  assertEquals((await response.json()).choices[0].message.content, "Hello");
  assertEquals(calls.upstream.length, 1);
  assertStringIncludes(calls.upstream[0].url, "https://api.openai.com/v1/chat/completions");
});

Deno.test("a registry row whose host is off the list for its wire format never receives a company key", async () => {
  const refused = [
    { ...COMPANY_ROUTE, base_url: "https://evil.example.test/v1" },
    { ...COMPANY_ROUTE, base_url: "https://api.openai.com:8443/v1" },
    { ...COMPANY_ROUTE, base_url: "https://user:pw@api.openai.com/v1" },
    { ...COMPANY_ROUTE, base_url: "https://api.openai.com/v1/../../evil" },
    { ...COMPANY_ROUTE, id: "g", wire_format: "google_gemini", base_url: "https://evil.example.test" },
    { ...COMPANY_ROUTE, id: "a", wire_format: "anthropic_messages", base_url: "http://api.anthropic.com" },
  ];

  for (const route of refused) {
    const { env, calls } = fake({ routes: [route], secrets: { OPENAI_KEY_PRIMARY: "company-key", GEMINI_KEY_PRIMARY: "company-key" } });
    const response = await handleCompanion(chatRequest(), env);

    assertEquals(response.status, 503, route.base_url);
    assertEquals(calls.upstream.length, 0, route.base_url);
  }
});

const CAPPED_ROUTE: Route = { ...COMPANY_ROUTE, usage_limit_hundredths: 10_000 };

Deno.test("parallel company requests cannot pass an account cap that a read-only check would admit", async () => {
  // The usage read reports nothing spent or reserved, so a read-only check admits every request.
  // Only the atomic acquire can stop the fifth one.
  const { env, calls } = fake({
    routes: [CAPPED_ROUTE],
    secrets: { OPENAI_KEY_PRIMARY: "company-key" },
    permitCap: 2,
  });

  const responses = await Promise.all(Array.from({ length: 5 }, () => handleCompanion(chatRequest(), env)));
  const statuses = responses.map((response) => response.status).sort();

  assertEquals(statuses, [200, 200, 402, 402, 402]);
  assertEquals(calls.upstream.length, 2);
  assertEquals(calls.permits.acquired.length, 2);
  assertEquals(calls.permits.finalized.length, 2);
});

Deno.test("a company route with no cap is refused before any permit or provider call", async () => {
  const { env, calls } = fake({
    routes: [{ ...COMPANY_ROUTE, usage_limit_hundredths: null }],
    secrets: { OPENAI_KEY_PRIMARY: "company-key" },
    permitCap: 10,
  });

  assertEquals((await handleCompanion(chatRequest(), env)).status, 503);
  assertEquals(calls.upstream.length, 0);
  assertEquals(calls.permits.acquired.length, 0);
});

Deno.test("a provider failure releases its permit and the next provider settles its own", async () => {
  const second: Route = { ...CAPPED_ROUTE, id: "route-second", model_id: "second", key_secret_name: "OPENAI_KEY_B" };
  let attempt = 0;
  const { env, calls } = fake({
    routes: [CAPPED_ROUTE, second],
    secrets: { OPENAI_KEY_PRIMARY: "a", OPENAI_KEY_B_PRIMARY: "b" },
    permitCap: 5,
    upstream: async () => {
      attempt += 1;

      return attempt === 1 ? new Response("", { status: 500 }) : Response.json(openAiAnswer(), { status: 200 });
    },
  });

  assertEquals((await handleCompanion(chatRequest(), env)).status, 200);
  assertEquals(calls.permits.released.length, 1);
  assertEquals(calls.permits.finalized.length, 1);
  assertEquals(calls.permits.acquired.length, 2);
});

Deno.test("an upstream body past the size cap is refused, success or error, and never failed over", async () => {
  const huge = "x".repeat(2 * 1024 * 1024);
  const success = fake({
    routes: [COMPANY_ROUTE],
    secrets: { OPENAI_KEY_PRIMARY: "company-key" },
    upstream: async () => Response.json(openAiAnswer(huge), { status: 200 }),
  });

  const answered = await handleCompanion(chatRequest(), success.env);

  assertEquals(answered.status, 502);
  assertEquals((await answered.json()).error.code, "malformed_upstream");
  assertEquals(success.calls.upstream.length, 1);

  const failing = fake({
    routes: [COMPANY_ROUTE],
    secrets: { OPENAI_KEY_PRIMARY: "company-key" },
    upstream: async () => new Response(huge, { status: 500 }),
  });

  assertEquals((await handleCompanion(chatRequest(), failing.env)).status, 502);
  assertEquals(failing.calls.upstream.length, 1);
});

Deno.test("a BYOK request is refused for a Google row with a port or a path, before any fetch", async () => {
  const gemini = { ...COMPANY_ROUTE, id: "route-gemini", model_id: "gemini-test", wire_format: "google_gemini", key_secret_name: "GEMINI_KEY" };

  for (const base of ["https://generativelanguage.googleapis.com:8443/v1beta", "https://generativelanguage.googleapis.com/x/v1beta"]) {
    const { env, calls } = fake({
      routes: [{ ...gemini, base_url: base }],
      secrets: { GEMINI_KEY_PRIMARY: "company-gemini" },
      customerKey: "customer-key",
    });

    const response = await handleCompanion(chatRequest(), env);

    assertEquals(response.status, 503);
    assertEquals(calls.upstream.length, 0);
  }
});

Deno.test("a BYOK request goes only to the Gemini host and never spends a company key", async () => {
  const { env, calls } = fake({
    routes: [COMPANY_ROUTE, {
      ...COMPANY_ROUTE,
      id: "route-gemini",
      model_id: "gemini-test",
      wire_format: "google_gemini",
      base_url: GOOGLE,
      key_secret_name: "GEMINI_KEY",
    }],
    secrets: { OPENAI_KEY_PRIMARY: "company-key", GEMINI_KEY_PRIMARY: "company-gemini" },
    customerKey: "customer-key",
    upstream: async () => new Response(JSON.stringify({ error: { status: "UNAUTHENTICATED" } }), { status: 401 }),
  });

  const response = await handleCompanion(chatRequest(), env);

  assertEquals(response.status, 401);
  assertEquals((await response.json()).error.code, "customer_key_refused");
  assertEquals(calls.upstream.length, 1);
  assertStringIncludes(calls.upstream[0].url, "generativelanguage.googleapis.com");
});
