/**
 * Node harness for index.ts, the Deno entry. Run with:
 *   node --test supabase/functions-pending/ocade-companion-model/index.node-harness.ts
 *
 * index.ts is loaded as written. Two shims stand in for the Deno runtime: a resolve hook maps
 * its npm: import to npm-stub.node.mjs, and a global Deno supplies env and serve. fetch is the
 * fake from this file. Every key value is an obviously fake placeholder.
 */
import { describe, test, before } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

const SUPABASE_URL = "https://fake-project.supabase.test";
const SECRET_KEY = "sb_secret_FAKE-INDEX-SERVICE-KEY-0001";
const PUBLIC_KEY = "sb_publishable_FAKE-INDEX-PUBLIC-KEY-0001";
const MANAGED_PRIMARY = "FAKE-INDEX-MANAGED-PRIMARY-0001";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const DEVICE_ID = "22222222-2222-4222-8222-222222222222";
const GOOD_TOKEN = "FAKE-INDEX-ACCESS-TOKEN-0001";
const ENDPOINT = "https://edge.fake.test/functions/v1/ocade-companion-model/v1/chat/completions";

const ENV: Record<string, string> = {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: PUBLIC_KEY }),
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET_KEY }),
  FAKE_PROVIDER_A_PRIMARY: MANAGED_PRIMARY,
};

const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
const logs: string[] = [];
let served: ((request: Request) => Promise<Response>) | null = null;

(globalThis as Record<string, unknown>).Deno = {
  env: { get: (name: string) => ENV[name] },
  serve: (handler: (request: Request) => Promise<Response>) => {
    served = handler;
  },
};

(globalThis as Record<string, unknown>).__fakeGetUser = async (token: string) =>
  token === GOOD_TOKEN ? { data: { user: { id: USER_ID } }, error: null } : { data: { user: null }, error: { message: "invalid" } };

console.log = (...args: unknown[]) => {
  logs.push(args.map(String).join(" "));
};

globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
  calls.push({ url, headers, body: typeof init?.body === "string" ? init.body : "" });

  if (url.startsWith(`${SUPABASE_URL}/rest/v1/jarvis_devices`)) {return Response.json([{ id: DEVICE_ID }]);}
  if (url.startsWith(`${SUPABASE_URL}/rest/v1/ai_models`)) {
    return Response.json([{
      id: "row-model-a",
      model_id: "model-a",
      priority: 10,
      ai_providers: { id: "prov-a", slug: "provider-a", wire_format: "openai_compatible", base_url: "https://provider-a.fake.test/v1", key_secret_name: "FAKE_PROVIDER_A", priority: 10 },
    }]);
  }
  if (url.startsWith(`${SUPABASE_URL}/rest/v1/rpc/`)) {
    const name = url.slice(`${SUPABASE_URL}/rest/v1/rpc/`.length);
    if (name === "ocade_read_registry_provider_key") {return Response.json(null);}
    if (name === "ocade_account_unlimited") {return Response.json([]);}
    if (name === "ocade_registry_grant_permit") {return Response.json([{ is_granted: true, granted_window_start: "2026-12-09T00:00:00.000Z" }]);}
    return Response.json(null);
  }
  if (url.startsWith("https://provider-a.fake.test/")) {
    return Response.json({
      id: "chatcmpl-index-1",
      object: "chat.completion",
      model: "model-a",
      choices: [{ index: 0, message: { role: "assistant", content: "Blue" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    });
  }

  return new Response("not found", { status: 404 });
}) as typeof fetch;

before(async () => {
  register("./npm-stub.node-hooks.mjs", import.meta.url);
  await import("./index.ts");
});

function chat(token: string | null = GOOD_TOKEN): Request {
  const headers: Record<string, string> = { "content-type": "application/json", "x-ocade-device-id": DEVICE_ID };
  if (token !== null) {headers.authorization = `Bearer ${token}`;}

  return new Request(ENDPOINT, { method: "POST", headers, body: JSON.stringify({ messages: [{ role: "user", content: "FAKE-PROMPT" }] }) });
}

describe("index.ts wiring under the Deno shim", () => {
  test("registers exactly one Deno.serve handler", () => {
    assert.equal(typeof served, "function");
  });

  test("a signed-in device gets a chat completion served with the managed key from env", async () => {
    const response = await served!(chat());
    const text = await response.text();

    assert.equal(response.status, 200);
    assert.equal(JSON.parse(text).choices[0].message.content, "Blue");
    const upstream = calls.find((c) => c.url.startsWith("https://provider-a.fake.test/"));
    assert.equal(upstream?.headers.authorization, `Bearer ${MANAGED_PRIMARY}`);
  });

  test("the device lookup carries the service key in apikey and never as a Bearer token", async () => {
    const device = calls.find((c) => c.url.includes("jarvis_devices"));

    assert.equal(device?.headers.apikey, SECRET_KEY);
    assert.equal(device?.headers.Authorization, undefined);
  });

  test("a bad token is refused with 401 and no upstream call", async () => {
    const before = calls.length;
    const response = await served!(chat("FAKE-BAD-TOKEN"));

    assert.equal(response.status, 401);
    assert.equal(calls.slice(before).filter((c) => c.url.startsWith("https://provider-a")).length, 0);
  });

  test("no key value appears in a response body, a log line or an outbound body", async () => {
    const response = await served!(chat());
    const visible = [await response.text(), ...logs, ...calls.map((c) => `${c.url} ${c.body}`)].join("\n");

    for (const secret of [SECRET_KEY, MANAGED_PRIMARY, GOOD_TOKEN]) {
      assert.equal(visible.includes(secret), false);
    }
    assert.equal(logs.some((line) => line.includes(MANAGED_PRIMARY)), false);
  });
});
