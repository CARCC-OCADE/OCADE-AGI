// deno-lint-ignore-file require-await -- test fakes are async to match the dependency contracts they stand in for
import { assert, equal, rejects } from "../_testing/assert.ts";

import { serviceRpc } from "./service-rpc.ts";

const url = "https://fixture.supabase.co";

Deno.test("a legacy service key is presented in headers only, never in the URL or the body", async () => {
  let seen: Request | undefined;

  const transport = async (input: string | URL | Request, init?: RequestInit) => {
    seen = new Request(input, init);

    return new Response("true");
  };

  await serviceRpc(url, "legacy-service-jwt", "ocade_claim_generation_transport", { p_user_id: "fixture-user" }, transport);

  assert(seen);
  equal(seen.headers.get("apikey"), "legacy-service-jwt");
  equal(seen.headers.get("authorization"), "Bearer legacy-service-jwt");
  assert(!seen.url.includes("legacy-service-jwt"));
  assert(!(await seen.text()).includes("legacy-service-jwt"));
});

Deno.test("a new secret key is never presented as a bearer token", async () => {
  let seen: Request | undefined;

  await serviceRpc(url, "sb_secret_fixture", "ocade_finalize_generation_permit", {}, async (input, init) => {
    seen = new Request(input, init);

    return new Response(null, { status: 204 });
  });

  equal(seen?.headers.get("apikey"), "sb_secret_fixture");
  equal(seen?.headers.has("authorization"), false);
});

Deno.test("a settlement call that never answers is abandoned instead of holding the final answer", async () => {
  const hung = (_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });

  await rejects(serviceRpc(url, "sb_secret_fixture", "ocade_finalize_generation_permit", {}, hung, 20));
});
