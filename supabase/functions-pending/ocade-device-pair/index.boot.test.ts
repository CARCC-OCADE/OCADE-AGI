/**
 * Boot test for index.ts, the Deno entry. Run with:
 *   node --test supabase/functions-pending/ocade-device-pair/index.boot.test.ts
 *
 * index.ts is loaded as written. A resolve hook maps its npm: import to npm-stub.node.mjs, and a
 * global Deno supplies env and serve. Every key value is an obviously fake placeholder.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

const SUPABASE_URL = "https://fake-project.supabase.test";
const PUBLIC_KEY = "sb_publishable_FAKE-PAIR-BOOT-PUBLIC-0001";
const SECRET_KEY = "sb_secret_FAKE-PAIR-BOOT-SECRET-0001";
const ENV: Record<string, string> = {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: PUBLIC_KEY }),
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: SECRET_KEY }),
};

test("index.ts boots: clients get the platform keys from the environment and serve is registered", async () => {
  const calls: { url: string; key: string }[] = [];
  let served: ((request: Request) => Promise<Response>) | null = null;

  Object.assign(globalThis, {
    __createClientCalls: calls,
    Deno: {
      env: { get: (name: string) => ENV[name] },
      serve: (handler: (request: Request) => Promise<Response>) => {
        served = handler;
      },
    },
  });
  register("./npm-stub.node-hooks.mjs", import.meta.url);

  await import("./index.ts");

  assert.deepEqual(calls, [
    { url: SUPABASE_URL, key: PUBLIC_KEY },
    { url: SUPABASE_URL, key: SECRET_KEY },
  ]);
  assert.notEqual(served, null);

  const preflight = await served!(new Request(`${SUPABASE_URL}/functions/v1/ocade-device-pair/start`, {
    method: "OPTIONS",
    headers: { Origin: "https://ocade.in" },
  }));

  assert.equal(preflight.status, 204);
});
