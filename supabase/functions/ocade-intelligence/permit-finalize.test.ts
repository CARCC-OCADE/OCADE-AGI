import { strict as assert } from "node:assert";

import { finalizeGenerationPermit } from "./permit-finalize.ts";

const input = {
  supabaseUrl: "https://project.test",
  serviceKey: "legacy-service-jwt",
  userId: "user-1",
  idempotencyKey: "idem-1",
};

Deno.test("B03: a rejected finalize call is reported with its status, not swallowed", async () => {
  const result = await finalizeGenerationPermit(input, async () => new Response("boom", { status: 500 }));

  assert.deepEqual(result, { ok: false, detail: "500" });
});

Deno.test("B03: a network throw during finalize is reported, not swallowed", async () => {
  const result = await finalizeGenerationPermit(input, async () => { throw new TypeError("fetch failed"); });

  assert.deepEqual(result, { ok: false, detail: "TypeError" });
});

Deno.test("finalize charges once through the finalize RPC and reports success on 204", async () => {
  const calls: { url: string; body: unknown; auth: string | null }[] = [];
  const result = await finalizeGenerationPermit(input, async (url, init) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)), auth: headers.get("Authorization") });

    return new Response(null, { status: 204 });
  });

  assert.deepEqual(result, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://project.test/rest/v1/rpc/ocade_finalize_generation_permit");
  assert.deepEqual(calls[0].body, { p_user_id: "user-1", p_idempotency_key: "idem-1", p_cost_hundredths: 100 });
  assert.equal(calls[0].auth, "Bearer legacy-service-jwt");
});
