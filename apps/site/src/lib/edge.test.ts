import { describe, expect, it } from "vitest";
import { callEdge, EdgeError, type EdgeTarget } from "./edge";

/** One fake answer per call: the status and the JSON body the function returns. */
function targetAnswering(status: number, body: unknown): EdgeTarget {
  const fetchImpl = (async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
  return { baseUrl: "https://p.supabase.co", publishableKey: "sb_publishable_test", fetchImpl };
}

async function errorFrom(status: number, body: unknown): Promise<EdgeError> {
  const failure = await callEdge(targetAnswering(status, body), "ocade-provider-keys", { method: "POST" }).catch(
    (err: unknown) => err,
  );
  expect(failure).toBeInstanceOf(EdgeError);
  return failure as EdgeError;
}

describe("callEdge error codes", () => {
  it.each([
    { status: 401, error: "BYOK_KEY_REJECTED" },
    { status: 429, error: "BYOK_PROVIDER_QUOTA" },
    { status: 503, error: "BYOK_PROVIDER_UNAVAILABLE" },
  ])("passes the $error code through with HTTP $status", async ({ status, error }) => {
    const failure = await errorFrom(status, { error });
    expect(failure.status).toBe(status);
    expect(failure.code).toBe(error);
  });

  it.each([
    { status: 400, error: "provider_refused" },
    { status: 429, error: "provider_quota" },
    { status: 503, error: "provider_unavailable" },
    { status: 401, error: "authentication_required" },
  ])("keeps the lowercase $error code unchanged", async ({ status, error }) => {
    const failure = await errorFrom(status, { error });
    expect(failure.code).toBe(error);
  });

  it("reports a key-shaped uppercase string as unknown, so no key text reaches the error", async () => {
    const failure = await errorFrom(400, { error: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn" });
    expect(failure.code).toBe("unknown");
    expect(failure.message).not.toContain("ABCDEFGH");
  });

  it("reports an uppercase string without the BYOK_ prefix as unknown", async () => {
    const failure = await errorFrom(400, { error: "PROVIDER_REFUSED" });
    expect(failure.code).toBe("unknown");
  });

  it("reports a BYOK_ code with a lowercase or hyphenated tail as unknown", async () => {
    expect((await errorFrom(400, { error: "BYOK_key_rejected" })).code).toBe("unknown");
    expect((await errorFrom(400, { error: "BYOK_KEY-REJECTED" })).code).toBe("unknown");
  });
});
