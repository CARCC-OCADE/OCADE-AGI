// deno-lint-ignore-file require-await -- test fakes are async to match the dependency contracts they stand in for
import { deepEqual, equal, rejects } from "../_testing/assert.ts";

import { credentialRpc } from "./transport.ts";

const url = "https://fixture.supabase.co";
const serviceKey = "sb_secret_fixture_service_key_value";

Deno.test("a void RPC succeeds without parsing a body that PostgREST never sends", async () => {
  const transport = async () => new Response(null, { status: 204 });

  equal(await credentialRpc(url, serviceKey, "ocade_delete_provider_key", { p_user_id: "account-a" }, transport), null);
});

Deno.test("the service key travels in headers only and a new secret key is never a bearer token", async () => {
  let seen: Request | undefined;

  await credentialRpc(url, serviceKey, "ocade_provider_key_metadata", { p_user_id: "account-a" }, async (input, init) => {
    seen = new Request(input, init);

    return new Response('{"configured":false}', { status: 200 });
  });

  equal(seen?.headers.get("apikey"), serviceKey);
  equal(seen?.headers.has("authorization"), false);
  equal(seen?.url.includes(serviceKey), false);
});

Deno.test("a failed RPC raises a fixed message that never echoes the response or the key", async () => {
  const transport = async () => new Response(`leaked ${serviceKey}`, { status: 500 });

  await rejects(credentialRpc(url, serviceKey, "ocade_save_provider_key", { p_user_id: "account-a", p_key: "k" }, transport));

  let message = "";

  try {
    await credentialRpc(url, serviceKey, "ocade_save_provider_key", { p_user_id: "account-a", p_key: "k" }, transport);
  } catch (error) {
    message = String((error as Error).message);
  }

  deepEqual(message, "Credential operation unavailable");
});
