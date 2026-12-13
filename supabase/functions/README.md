# Production intelligence boundary

`ocade-intelligence/` contains the existing production Edge Function, imported from
its verified server export and adapted to relative Deno imports. It authenticates
Supabase users, atomically claims a user-bound single-use generation permit and
streams normalized Gemini events. Browser inputs cannot select a model or provider
key. Keys remain in existing Supabase secrets; none belong in customer downloads.

The owner-authorized repair pins Gemini 3.5 Flash Lite after the previous default
returned `UNAVAILABLE`. The primary production key passed the Google catalog and
real generation checks, then the full authenticated streaming candidate returned
`I am OCADE.`, usage and a final event. This identity prefix remains stable across
conversation turns. The core Python agent prompt and tool surface are unchanged.

Run the root JavaScript workspace check with `pnpm --dir tests-js check`. The Deno
behaviour tests beside each function run with `deno test --config supabase/functions/deno.json supabase/functions/`. It covers
identity/history, authentication, permit refusal, quota without key rotation,
key-local failover, sources, tools, usage and incomplete/blocked streams. The normal
repository health gates also apply; do not exempt this imported implementation.

Deploy all `.ts` files with `index.ts` as the entrypoint and JWT verification enabled.
First validate a candidate on the separate `ocade-intelligence-verification` function
in the production project using a disposable non-admin test account. A successful
mock test alone is insufficient. Keep the previous complete function export private
for rollback, verify deployment readback and repeat authenticated live inference,
permit replay refusal and anonymous refusal after replacing the live function.
Never route customer traffic to the verification function or include private test
sessions in a third-party browser service.

Google project quotas remain provider-controlled; no unlimited allowance is claimed.
This boundary does not establish BYOK, billing or canonical Python engine execution.
