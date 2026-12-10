# E2E model routing (google_gemini)

Proves the companion model proxy routes through the `google_gemini` adapter, on the managed slot and with a customer key (BYOK).

- `supabase/functions-pending/ocade-companion-model/handler.gemini.test.ts`: Deno tests, fetch stubbed. Covers: one charge per managed request (also across slot rotation), net zero charge on every failure path, no charge ever for BYOK, `BYOK_KEY_REJECTED` for Gemini 400 `API_KEY_INVALID`, 401 and 403 (key marked invalid, no managed fallback), `stream:true` refused before any charge.
- `scripts/ci/e2e-model-routing/live_gemini.ts`: real Gemini calls, only when `GEMINI_API_KEY` is set (3 calls, cap 6, `gemini-3.5-flash-lite`, 64 output tokens). Supabase is stubbed; the key is never printed.
- `.github/workflows/e2e-model-routing.yml`: runs both on `claude/**` pushes and manually. Needs repository secret `GEMINI_API_KEY` for the live step; without it the step prints a notice and skips.

Run locally: `cd supabase/functions-pending && deno test ocade-companion-model/handler.gemini.test.ts`.

Note: streaming is not supported by the proxy; `stream:true` answers 400 `invalid_request` before any charge or upstream call.
