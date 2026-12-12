import { strict as assert } from "node:assert";

import { handleOnlineIntelligence, type OnlineHandlerDependencies } from "./edge-handler.ts";

const ORIGIN = "https://ocade.in";

function chatRequest(): Request {
  return new Request("https://functions.test/ocade-intelligence", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Authorization: "Bearer test-token" },
    body: JSON.stringify({
      permit: { id: "permit-1", generationId: "gen-1", idempotencyKey: "idem-1", source: "server", surface: "chat" },
      generationId: "gen-1",
      idempotencyKey: "idem-1",
      surface: "chat",
      messages: [{ role: "user", content: "hello" }],
      tools: [],
      attachments: [],
      privacy: { onlineInferenceConsented: true, sealed: false },
    }),
  });
}

function dependencies(overrides: Partial<OnlineHandlerDependencies> = {}): OnlineHandlerDependencies {
  return {
    allowedOrigins: new Set([ORIGIN]),
    providerReady: true,
    verifyJwt: async () => ({ userId: "user-1" }),
    claimPermit: async () => ({ ok: true }),
    callProvider: async () => new Response("{}", { status: 200 }),
    ...overrides,
  };
}

Deno.test("B02: a throw from the permit claim answers 503 with CORS and logs the error", async () => {
  const logged: unknown[][] = [];
  const providerCalls: unknown[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => { logged.push(args); };

  try {
    const response = await handleOnlineIntelligence(chatRequest(), dependencies({
      claimPermit: async () => { throw new TypeError("fetch failed"); },
      callProvider: async (input) => { providerCalls.push(input); return new Response("{}", { status: 200 }); },
    }));

    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), ORIGIN);
    assert.deepEqual(await response.json(), { error: "online_unavailable" });
    assert.equal(logged.length, 1, "exactly one error line is logged");
    assert.equal(logged[0][0], "ocade.permit_claim_failed");
    assert.match(String(logged[0][1]), /TypeError/);
    assert.equal(providerCalls.length, 0, "no provider call without a claimed permit");
  } finally {
    console.error = originalError;
  }
});
