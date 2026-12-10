/**
 * Live Gemini routing check through the companion handler. Run (Deno 2.x):
 *   deno run --allow-net --allow-env scripts/ci/e2e-model-routing/live_gemini.ts
 *
 * Runs only when GEMINI_API_KEY is set. Supabase is an in-memory stub; only the Gemini call is real.
 * At most MAX_CALLS real calls, output capped at 64 tokens, cheapest Flash model (Flash-Lite, the
 * default of supabase/functions/ocade-intelligence/online-models.ts). The key is never printed.
 */
import { createCompanionHandler } from "../../../supabase/functions-pending/ocade-companion-model/handler.ts";

const MAX_CALLS = 6;
const MODEL = "gemini-3.5-flash-lite";
const BASE = "https://generativelanguage.googleapis.com";
const SB = "https://stub.supabase.test";
const USER = "11111111-1111-4111-8111-111111111111";
const DEVICE = "22222222-2222-4222-8222-222222222222";
const BAD_KEY = "AIzaSy-deliberately-invalid-key-0000000000";

const realKey = Deno.env.get("GEMINI_API_KEY") ?? "";

if (!realKey) {
  console.log("::notice::GEMINI_API_KEY not set; live Gemini check skipped.");
  Deno.exit(0);
}
console.log(`::add-mask::${realKey}`);

let realCalls = 0;
let grants = 0;
let refunds = 0;
let byok: "none" | { key: string } | "invalid" = "none";
const failures: string[] = [];

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

function makeHandler(env: Record<string, string>) {
  return createCompanionHandler({
    supabaseUrl: SB,
    serviceKey: "sb_secret_STUB",
    env: (n) => env[n],
    verifyToken: (t) => Promise.resolve(t === "tok" ? USER : null),
    log: () => {},
    fetch: (input, init) => {
      if (input.startsWith(`${SB}/rest/v1/rpc/`)) {
        const name = input.slice(`${SB}/rest/v1/rpc/`.length);

        if (name === "ocade_read_registry_provider_key") {
          return Promise.resolve(json(byok === "none" ? [] : byok === "invalid" ? [{ key_status: "invalid", api_key: null }] : [{ key_status: "active", api_key: byok.key }]));
        }
        if (name === "ocade_registry_grant_permit") {
          grants++;

          return Promise.resolve(json([{ is_granted: true, granted_window_start: "2026-12-09T00:00:00.000Z" }]));
        }
        if (name === "ocade_registry_refund_permit") {
          refunds++;

          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (name === "ocade_mark_registry_provider_key_invalid") {
          byok = "invalid";

          return Promise.resolve(json(true));
        }

        return Promise.resolve(json(null));
      }
      if (input.includes("jarvis_devices")) {return Promise.resolve(json([{ id: DEVICE }]));}
      if (input.includes("ai_models")) {
        return Promise.resolve(json([{
          id: "row-gemini", model_id: MODEL, priority: 10,
          ai_providers: { id: "prov-gemini", slug: "google-gemini", wire_format: "google_gemini", base_url: BASE, key_secret_name: "GEMINI_API_KEY", priority: 10 },
        }]));
      }

      if (realCalls >= MAX_CALLS) {throw new Error("real call budget exceeded");}
      realCalls++;

      return fetch(input, init);
    },
  });
}

async function ask(handler: (r: Request) => Promise<Response>) {
  const res = await handler(new Request("https://edge.test/v1/chat/completions", {
    method: "POST",
    headers: { authorization: "Bearer tok", "x-ocade-device-id": DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "user", content: "Reply with one short word." }], max_tokens: 64 }),
  }));

  return { status: res.status, body: await res.json() };
}

function expect(name: string, cond: boolean) {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}`);
  if (!cond) {failures.push(name);}
}

// 1. Valid key on the managed slot: text back, one charge kept.
let r = await ask(makeHandler({ GEMINI_API_KEY_PRIMARY: realKey }));
const text = r.body?.choices?.[0]?.message?.content;

expect("managed valid key returns non-empty text", r.status === 200 && typeof text === "string" && text.trim().length > 0);
expect("managed charged exactly once, no refund", grants === 1 && refunds === 0);

// 2. Valid BYOK: text back, no charge.
const g0 = grants;

byok = { key: realKey };
r = await ask(makeHandler({}));
expect("BYOK valid key returns non-empty text", r.status === 200 && (r.body?.choices?.[0]?.message?.content ?? "").trim().length > 0);
expect("BYOK valid key not charged", grants === g0);

// 3. Deliberately bad BYOK key: BYOK_KEY_REJECTED, no charge.
byok = { key: BAD_KEY };
r = await ask(makeHandler({}));
expect("bad BYOK key is BYOK_KEY_REJECTED (401)", r.status === 401 && r.body?.error?.code === "BYOK_KEY_REJECTED");
expect("bad BYOK key not charged", grants === g0 && refunds === 0);

console.log(`live_calls=${realCalls} max=${MAX_CALLS} checks_failed=${failures.length} charges=${grants} refunds=${refunds}`);
Deno.exit(failures.length === 0 ? 0 : 1);
