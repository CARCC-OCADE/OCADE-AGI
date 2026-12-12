import { strict as assert } from "node:assert";

import { handleProviderKeys, type KeyDependencies } from "./handler.ts";
import { createWindowLimiter } from "./rate-limit.ts";

const ORIGIN = "https://ocade.in";
const KEY = "a".repeat(30);

function harness() {
  let now = 0;
  const validated: string[] = [];
  const dependencies: KeyDependencies = {
    verifyJwt: async (token) => (token.startsWith("user-") ? { userId: token } : null),
    metadata: async () => ({ configured: true, lastFour: "aaaa" }),
    save: async () => {},
    remove: async () => {},
    validate: async (key) => { validated.push(key); return "valid"; },
    admitValidation: createWindowLimiter({ limit: 5, windowMs: 60_000, now: () => now }),
  };

  return {
    dependencies,
    validated,
    advance(ms: number) { now += ms; },
  };
}

function post(token = "user-1", origin = ORIGIN): Request {
  return new Request("https://functions.test/ocade-provider-keys", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key: KEY }),
  });
}

Deno.test("B06: a sixth validation in one window is refused with 429 before any paid call", async () => {
  const { dependencies, validated } = harness();

  for (let i = 0; i < 5; i += 1) {
    const accepted = await handleProviderKeys(post(), dependencies);

    assert.equal(accepted.status, 200);
    await accepted.json();
  }

  const refused = await handleProviderKeys(post(), dependencies);

  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.deepEqual(await refused.json(), { error: "rate_limited" });
  assert.equal(validated.length, 5, "the refused request never reached the provider");
});

Deno.test("B06: the validation allowance belongs to each user, not to the function", async () => {
  const { dependencies } = harness();

  for (let i = 0; i < 5; i += 1) {
    (await handleProviderKeys(post("user-1"), dependencies)).body?.cancel();
  }

  const exhausted = await handleProviderKeys(post("user-1"), dependencies);

  assert.equal(exhausted.status, 429, "user-1 has spent the allowance");
  await exhausted.json();

  const other = await handleProviderKeys(post("user-2"), dependencies);

  assert.equal(other.status, 200);
  await other.json();
});

Deno.test("B06: the allowance is restored when the window ends", async () => {
  const time = harness();

  for (let i = 0; i < 5; i += 1) {
    (await handleProviderKeys(post(), time.dependencies)).body?.cancel();
  }

  const exhausted = await handleProviderKeys(post(), time.dependencies);

  assert.equal(exhausted.status, 429, "the allowance is spent inside the window");
  await exhausted.json();

  time.advance(60_000);
  const restored = await handleProviderKeys(post(), time.dependencies);

  assert.equal(restored.status, 200);
  await restored.json();
});

Deno.test("B06: refused origins and unauthenticated calls do not spend the allowance", async () => {
  const { dependencies, validated } = harness();

  for (let i = 0; i < 10; i += 1) {
    const forbidden = await handleProviderKeys(post("user-1", "https://evil.test"), dependencies);

    assert.equal(forbidden.status, 403);
    await forbidden.json();

    const anonymous = await handleProviderKeys(post("nobody"), dependencies);

    assert.equal(anonymous.status, 401);
    await anonymous.json();
  }

  for (let i = 0; i < 5; i += 1) {
    const accepted = await handleProviderKeys(post(), dependencies);

    assert.equal(accepted.status, 200);
    await accepted.json();
  }

  assert.equal(validated.length, 5);
});
