// deno-lint-ignore-file require-await -- test fakes are async to match the dependency contracts they stand in for
import { assert, deepEqual, equal, match } from "../_testing/assert.ts";

import { handleProviderKeys, type KeyDependencies } from "./handler.ts";
import type { Candidate } from "./providers.ts";
import { keyCheckFromStatus } from "./validation.ts";

const origin = "https://ocade.in";
const endpoint = "https://fixture.supabase.co/functions/v1/ocade-provider-keys";
const key = "fixture_customer_key_1234567890";

function request(method: string, payload?: unknown, token = "fixture-token", headers: Record<string, string> = {}): Request {
  return new Request(endpoint, {
    method,
    headers: { Origin: origin, Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
}

interface Recorded {
  saved: Array<[string, string]>;
  removed: string[];
  validated: string[];
}

function harness(overrides: Partial<KeyDependencies> = {}): { deps: KeyDependencies; seen: Recorded } {
  const seen: Recorded = { saved: [], removed: [], validated: [] };

  const deps: KeyDependencies = {
    verifyJwt: async () => ({ userId: "account-a" }),
    metadata: async () => ({ configured: true, lastFour: "7890", updatedAt: "2026-12-01T00:00:00Z" }),
    readStored: async () => key,
    save: async (userId, value) => {
      seen.saved.push([userId, value]);
    },
    remove: async (userId) => {
      seen.removed.push(userId);
    },
    validate: async (candidate: Candidate) => {
      seen.validated.push(candidate.key);

      return "valid";
    },
    ...overrides,
  };

  return { deps, seen };
}

Deno.test("a validated key is bound to the verified identity and only masked metadata leaves the boundary", async () => {
  const { deps, seen } = harness();
  const response = await handleProviderKeys(request("POST", { key, userId: "account-b" }), deps);
  const text = await response.text();

  equal(response.status, 200);
  deepEqual(seen.saved, [["account-a", key]]);
  deepEqual(JSON.parse(text), { configured: true, lastFour: "7890", updatedAt: "2026-12-01T00:00:00Z" });
  equal(text.includes(key), false);
  equal(response.headers.get("Cache-Control"), "no-store");
});

Deno.test("the masked read returns only the fields the boundary defines, even when storage returns more", async () => {
  const { deps } = harness({
    metadata: async () => ({
      configured: true,
      lastFour: "7890",
      updatedAt: "2026-12-01T00:00:00Z",
      secret_id: "7f0c1a2e-0000-4000-8000-000000000000",
      decrypted_secret: key,
    }),
  });

  const text = await (await handleProviderKeys(request("GET"), deps)).text();

  deepEqual(JSON.parse(text), { configured: true, lastFour: "7890", updatedAt: "2026-12-01T00:00:00Z" });
  equal(text.includes(key), false);
});

Deno.test("an absent or malformed masked record reads as not configured and carries no value", async () => {
  for (const stored of [null, [], { configured: "yes", lastFour: "toolongvalue" }]) {
    const { deps } = harness({ metadata: async () => stored as never });
    const response = await handleProviderKeys(request("GET"), deps);

    equal(response.status, 200);
    deepEqual(await response.json(), { configured: false });
  }
});

Deno.test("a provider refusal, quota or outage never replaces the stored key", async () => {
  for (const [verdict, status] of [["invalid", 400], ["quota", 429], ["unavailable", 503]] as const) {
    const { deps, seen } = harness({ validate: async () => verdict });
    const response = await handleProviderKeys(request("POST", { key }), deps);

    equal(response.status, status);
    deepEqual(seen.saved, []);
  }
});

Deno.test("a malformed key is refused before any provider call", async () => {
  const { deps, seen } = harness();
  const response = await handleProviderKeys(request("POST", { key: "short" }), deps);

  equal(response.status, 400);
  deepEqual(await response.json(), { error: "invalid_key" });
  deepEqual(seen.validated, []);
});

Deno.test("anonymous, foreign-origin and oversized requests never validate or store a key", async () => {
  const anonymous = harness({ verifyJwt: async () => null });
  equal((await handleProviderKeys(request("POST", { key }), anonymous.deps)).status, 401);

  const foreign = request("POST", { key }, "fixture-token", { Origin: "https://attacker.invalid" });
  equal((await handleProviderKeys(foreign, anonymous.deps)).status, 403);

  const huge = request("POST", { key: "a".repeat(3000) }, "fixture-token", { "Content-Length": "3000" });
  equal((await handleProviderKeys(huge, anonymous.deps)).status, 413);

  deepEqual(anonymous.seen.validated, []);
  deepEqual(anonymous.seen.saved, []);
});

Deno.test("revocation uses the verified owner and does not expose storage errors", async () => {
  const { deps, seen } = harness();
  deepEqual(await (await handleProviderKeys(request("DELETE"), deps)).json(), { configured: false });
  deepEqual(seen.removed, ["account-a"]);

  const failing = harness({ metadata: async () => { throw new Error(key); } });
  const failed = await handleProviderKeys(request("GET"), failing.deps);

  equal(failed.status, 503);
  equal((await failed.text()).includes(key), false);
});

Deno.test("an unreachable provider check is reported as unavailable and stores nothing", async () => {
  const { deps, seen } = harness({ validate: async () => { throw new Error("socket reset"); } });
  const response = await handleProviderKeys(request("POST", { key }), deps);

  equal(response.status, 503);
  deepEqual(await response.json(), { error: "service_unavailable" });
  deepEqual(seen.saved, []);
});

Deno.test("the official browser SDK can preflight its client-info header", async () => {
  const preflight = new Request(endpoint, {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Headers": "authorization,apikey,content-type,x-client-info" },
  });

  const response = await handleProviderKeys(preflight, harness().deps);

  equal(response.status, 204);
  match(response.headers.get("Access-Control-Allow-Headers") ?? "", /x-client-info/);
});

Deno.test("a chunked body past the cap is refused without being buffered or validated", async () => {
  const { deps, seen } = harness();
  let pulled = 0;

  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1;
      controller.enqueue(new Uint8Array(1024).fill(97));

      if (pulled > 50) {controller.close();}
    },
  });

  const chunked = new Request(endpoint, {
    method: "POST",
    headers: { Origin: origin, Authorization: "Bearer fixture-token", "Content-Type": "application/json" },
    body: stream,
    duplex: "half",
  } as RequestInit);

  equal((await handleProviderKeys(chunked, deps)).status, 413);
  assert(pulled < 10, `read ${pulled} KiB past the cap`);
  deepEqual(seen.validated, []);
});

Deno.test("a candidate test checks the supplied key and stores nothing, reporting only a category", async () => {
  const { deps, seen } = harness({ validate: async (candidate: Candidate) => {
    seen.validated.push(candidate.key);

    return "model_unavailable";
  } });
  const response = await handleProviderKeys(request("POST", { action: "test", provider: "google", key }), deps);
  const text = await response.text();

  equal(response.status, 200);
  deepEqual(JSON.parse(text), { result: "model_unavailable" });
  deepEqual(seen.validated, [key]);
  deepEqual(seen.saved, []);
  equal(text.includes(key), false);
});

Deno.test("a saved-key test reads only the caller's stored key and reports not_configured when none is saved", async () => {
  const configured = harness();
  deepEqual(await (await handleProviderKeys(request("POST", { action: "test-saved" }), configured.deps)).json(), { result: "valid" });
  deepEqual(configured.seen.validated, [key]);

  const empty = harness({ readStored: async () => null });
  deepEqual(await (await handleProviderKeys(request("POST", { action: "test-saved" }), empty.deps)).json(), { result: "not_configured" });
  deepEqual(empty.seen.validated, []);
});

Deno.test("an anonymous test request is refused before its body is read or any provider is called", async () => {
  const { deps, seen } = harness({ verifyJwt: async () => null });
  const response = await handleProviderKeys(request("POST", { action: "test", provider: "google", key }), deps);

  equal(response.status, 401);
  deepEqual(seen.validated, []);
});

Deno.test("the pinned model's own status is never mistaken for a verdict on the customer's key", () => {
  equal(keyCheckFromStatus(200), "valid");
  equal(keyCheckFromStatus(400), "invalid");
  equal(keyCheckFromStatus(403), "invalid");
  equal(keyCheckFromStatus(429), "quota");
  equal(keyCheckFromStatus(404), "unavailable");
  equal(keyCheckFromStatus(503), "unavailable");
});
