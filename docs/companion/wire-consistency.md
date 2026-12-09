# Companion wire-format consistency: Python adapters vs edge proxy

Static comparison of the Python wire adapters with the Deno edge function that calls providers on
their behalf. No code was changed and no tests were run. Read-only: no Supabase or Cloudflare
writes.

Sides compared:

- Python: `agent/transports/wire_adapters/` (`openai_compatible.py`, `google_gemini.py`,
  `anthropic_messages.py`, shared `base.py`, selection `selection.py`), plus
  `agent/anthropic_message_convert.py`, which the Anthropic adapter calls.
- Edge: `supabase/functions-pending/ocade-companion-model/index.ts` (routing, send, failover) and
  `supabase/functions-pending/_shared/adapters.ts` (request build, answer parse, decision table).
- Base-URL contract: header comment of `supabase/migrations-pending/20261210000000_model_registry.sql`
  lines 17-20.

Path references below are relative to the worktree root. "Py" means the Python side, "Edge" means
the Deno side. Line numbers were taken from each file on its own.

## Summary

- Checked per format: request path, auth header, body shape, response fields, error handling.
- Auth header names match for all three formats. Anthropic `anthropic-version` and the
  `x-goog-api-key` / `Authorization: Bearer` names match. Body keys for the common subset match.
- 26 mismatches: 3 for OpenAI-compatible, 10 for Google Gemini, 9 for Anthropic Messages, 4
  cross-format.
- Most consequential: G1 and A1 (base-URL convention, so requests fail depending on how the stored
  base URL is written) and A3 (Python drops all but the last system message).

## Per-format check

| Check | OpenAI-compatible | Google Gemini | Anthropic Messages |
|---|---|---|---|
| Request path | Match (base + `/chat/completions`) | **Mismatch** (G1, G2) | **Mismatch** (A1) |
| Auth header | Match (`Authorization: Bearer`) | Match (`x-goog-api-key`) | Match (`x-api-key`, `anthropic-version: 2023-06-01`) |
| Body shape | Mismatch (X1) | Mismatch (G3, X1) | Mismatch (A2, A3, A4, A5, X1) |
| Response fields | Mismatch (O1, O2, O3) | Mismatch (G4 to G8) | Mismatch (A6 to A9) |
| Error handling | Mismatch (X2 to X4) | Mismatch (G9, G10) | Status-class mapping matches; cross-format X2 to X4 apply |

## Mismatches

IDs run without gaps within each group. "Py" and "Edge" give file:line on each side.

### OpenAI-compatible

**O1. Null content.** Py `openai_compatible.py:50` returns `message.get("content") or ""`, so a null
content becomes `""`. Edge `adapters.ts:261-272` passes the provider body through unchanged
(`:270-271`), so a null content reaches the caller as `null`.

**O2. finish_reason contract.** Py `openai_compatible.py:52` defaults a missing value to `"stop"`
and passes any other string through. Edge `adapters.ts:261-272` does no default, and its declared
type `FinishReason` (`adapters.ts:28`, `:37`) lists only `stop`, `length`, `content_filter`. A
provider value such as `tool_calls`, or a missing field, breaks the declared type.

**O3. tool_calls.** Py `openai_compatible.py:51` hard-codes `tool_calls=None` and drops any tool
call data. Edge `adapters.ts:270-271` forwards the provider's `tool_calls` unchanged. The Python
request never sends `tools`, so this only shows up if a provider returns tool calls anyway.

### Google Gemini

**G1. Base-URL contract (path).** Py `google_gemini.py:3` and `:52` expect `base_url` to include
`/v1beta`. Edge `adapters.ts:193` hard-codes `/v1beta/models/...` onto the stored base. The
migration header (lines 17-19) says `base_url` is the API root and the function appends
`/v1beta/...`, which matches Edge and not Py. With a Py-style base
(`https://generativelanguage.googleapis.com/v1beta`) the edge URL becomes `/v1beta/v1beta/models/`.
With a host-only base, Py builds `.../models/...` with no version segment.

**G2. Model path prefix.** Py `google_gemini.py:29-31` accepts a `models/` prefix on the model id.
Edge `adapters.ts:193` always adds `models/` and runs `encodeURIComponent`, so `models/x` becomes
`models/models%2Fx`.

**G3. systemInstruction shape.** Py `google_gemini.py:44` sends one text part, joining system
messages with `\n\n`. Edge `adapters.ts:196` sends one part per system message. Same meaning,
different wire shape.

**G4. Thought parts.** Py `google_gemini.py:70` skips parts where `thought` is true. Edge
`adapters.ts:305` concatenates every part's text, so thought content can reach the caller.

**G5. Candidate without content.** Py `google_gemini.py:66-67` treats missing `content` or `parts`
as an empty answer. Edge `adapters.ts:287-291` rejects it as `malformed_upstream`
(`gemini_parts`). A safety-stopped candidate that carries no content gives `""` with
`content_filter` on Py and a 502 on Edge.

**G6. finishReason.** Py `google_gemini.py:75` maps missing or unknown values to `"stop"`. Edge
`adapters.ts:293-295` rejects them as `malformed_upstream` (`gemini_finish_reason`).

**G7. usageMetadata absent.** Py `google_gemini.py:76` and `:80-82` return `usage=None`. Edge
`adapters.ts:299-300` rejects the whole answer as `malformed_upstream` (`gemini_usage`).

**G8. Total tokens.** Py `google_gemini.py:86` uses the provider's `totalTokenCount`. Edge
`adapters.ts:313` computes `prompt + completion`. They differ whenever Gemini reports tokens
outside prompt and candidates, such as thinking tokens.

**G9. Blocked prompt classification.** Py `google_gemini.py:61-64` raises a generic
`WireProtocolError` that carries `blockReason` in its text. Edge `adapters.ts:277-282` returns
`blocked_by_provider`, which `index.ts:301-302` turns into 422.

**G10. Key refused on HTTP 400.** Py `base.py:153-160` treats only 401 and 403 as auth errors, so a
Gemini 400 `API_KEY_INVALID` becomes `WireRequestError`. Edge `adapters.ts:378-389` classifies the
same response as `key_refused` and moves to the next slot.

### Anthropic Messages

**A1. Base-URL contract (path).** Py `anthropic_messages.py:3-4` and `:50-53` accept a bare host or
a host ending in `/v1`, appending `/v1` only when missing. Edge `adapters.ts:212` always appends
`/v1/messages`, and the migration header (line 20) matches the edge contract. A base ending in `/v1`
gives `/v1/v1/messages` on Edge.

**A2. Default max_tokens.** Py `anthropic_messages.py:19` and `:43` default to 4096. Edge
`adapters.ts:59` and `:217` default to 1024. A caller that omits `max_tokens` gets truncated at 1024
on the edge.

**A3. Multiple system messages.** Py `anthropic_messages.py:36-40` calls
`convert_messages_to_anthropic`, which at `agent/anthropic_message_convert.py:773-774` assigns
`system` on every system message, so only the last one survives. Edge `adapters.ts:209` and `:218`
join all system messages with `\n\n`. System text is dropped on the Py side and kept on the edge.

**A4. Empty user content.** Py `agent/anthropic_message_convert.py:488-489` substitutes
`"(empty message)"` for empty or blank user content. Edge `adapters.ts:219-222` sends the empty
string as is.

**A5. Role normalization.** Py `agent/anthropic_message_convert.py:542-556` merges consecutive
same-role messages, and `:689-701` prepends a placeholder user turn when the first message is not a
user turn. Edge `adapters.ts:219-222` does neither.

**A6. Response shape checks.** Py `anthropic_messages.py:60-62` requires only a `content` list. Edge
`adapters.ts:318` also requires `type === "message"` and a string `id`, and `:322` rejects the whole
answer if any content block is not an object.

**A7. stop_reason.** Py `anthropic_messages.py:20-26` maps `tool_use` to `tool_calls` (`:24`) and has
no entry for `model_context_window_exceeded`. Py `:70` defaults missing or unknown values to
`"stop"`. Edge `adapters.ts:253-259` maps `model_context_window_exceeded` to `length` and has no
`tool_use` entry. Edge `adapters.ts:324-326` rejects missing or unknown values.

**A8. Usage accounting.** Py `anthropic_messages.py:75-85` sets `prompt_tokens = input_tokens`
(`:78`, `:81`), reports `cache_read_input_tokens` as `cached_tokens` (`:84`), and ignores
`cache_creation_input_tokens`. Edge `adapters.ts:331-352` sets
`prompt_tokens = input + cache_creation + cache_read` (`:341`). The same response gives different
prompt counts on the two sides.

**A9. usage absent.** Py `anthropic_messages.py:76-77` returns `usage=None`. Edge `adapters.ts:330`
rejects the whole answer as `malformed_upstream` (`anthropic_usage`).

### Cross-format

**X1. Feature gap: top_p and stop.** Py builds no `top_p` or stop field in any format:
`openai_compatible.py:21-28`, `google_gemini.py:45-51`, `anthropic_messages.py:41-49`. Edge forwards
them: `adapters.ts:177-178` (OpenAI), `:186-189` (Gemini `topP`, `stopSequences`), `:222-224`
(Anthropic `top_p`, `stop_sequences`). `WireAdapter.build_request` has no parameter for them.

**X2. Timeout.** Py `base.py:24` uses 60 s. Edge `index.ts:40` and `:278` use 25 s. A slow provider
fails on the edge, and the request moves to the next provider, while Py keeps waiting.

**X3. 429 handling.** Py `base.py:155-157` returns a retryable `WireRateLimitError` with Retry-After.
Edge `adapters.ts:391` treats 429 as project quota and moves to the next provider. `index.ts:362`
then returns 429 `provider_quota` to the caller, and retry is left to the caller. This matches the
policy comment at `adapters.ts:366-370`, but the Python classification differs.

**X4. Redirects.** Py `base.py:213` creates an `httpx.Client` with default settings, so 3xx
responses are not followed. They fall through to the JSON parse at `base.py:231-236` and become
`WireProtocolError`. Edge `index.ts:277` sets `redirect: "error"`, which becomes a transport failure
at `index.ts:336-339`.

## Matching items

- Auth header names and values: `openai_compatible.py:32` against `adapters.ts:171`;
  `google_gemini.py:56` against `adapters.ts:194`; `anthropic_messages.py:56` against
  `adapters.ts:213`. Anthropic `anthropic-version` is `2023-06-01` on both sides.
- Gemini contents shape: `google_gemini.py:38-41` against `adapters.ts:197-202` (`assistant` becomes
  `model`, others `user`, system excluded).
- Gemini finishReason map for `STOP`, `MAX_TOKENS` and the safety reasons: `google_gemini.py:15-23`
  against `adapters.ts:243-251`.
- Anthropic stop map for `end_turn`, `stop_sequence`, `max_tokens`, `refusal`:
  `anthropic_messages.py:20-26` against `adapters.ts:253-259`.
- Anthropic text-block join: `anthropic_messages.py:63-66` against `adapters.ts:342-345`.
- Error taxonomy by status class: `base.py:153-160` against `adapters.ts:387-395` for 401/403 (key
  refused), 5xx (provider unavailable) and other 4xx (request refused).
- Non-JSON 2xx body: `base.py:231-236` against `index.ts:292-293`. Both reject it.
- Key redaction: Py scrubs the key from error text (`base.py:148-151`). Edge never forwards upstream
  text (`adapters.ts:4-6`, `index.ts:292-293`).
- Message validation: `normalize_messages` (`base.py:134-145`) against `parseMessages`
  (`adapters.ts:97-120`).

## Notes

- The base-URL contract is taken from the migration header and the Python docstrings. This check
  did not read live `ai_providers` rows, so the stored base URLs are not verified.
- `supabase/functions-pending/_shared/adapters.test.ts` was not read for this check and was not
  run.
- Scope: this covers the text-completion path only. Streaming is refused on the edge
  (`adapters.ts:136-137`) and is not implemented in the Python adapters, so it is not compared.
