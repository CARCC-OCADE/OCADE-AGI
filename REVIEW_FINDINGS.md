# Review findings: origin/main to origin/fix/production-verification

Scope: `git diff origin/main...origin/fix/production-verification` (87 commits, 994 files, +20438 / -2964).
Code is identical in `origin/claude/great-bohr-9m39w0` for every file reviewed here (see INTEGRATION_PLAN.md section 2).
No code was changed. Findings are reported, not fixed.

Security classification follows SECURITY.md. None of the findings below crosses a §3.1 boundary (no sandbox escape,
no unauthorized dispatch, no credential exfiltration). They are §3.2 hardening or ordinary defects, so they may be
filed publicly.

## Findings, ranked by severity

### F1. High. Edge functions call three RPCs that no migration on this branch defines

- Calls: `supabase/functions/ocade-intelligence/index.ts:121` (`ocade_claim_generation_transport`), `:160` (`ocade_finalize_generation_permit`), and `supabase/functions/ocade-provider-keys/index.ts:27` (`ocade_account_unlimited`). The branch's own test `supabase/tests/approved_usage_policy.sql:21-24` also calls the first two.
- Repro:
  `git grep -n "function public.ocade_claim_generation_transport" origin/fix/production-verification -- supabase` returns nothing. The same holds for `ocade_finalize_generation_permit` and `ocade_account_unlimited`.
  The definitions exist only on other branches' snapshot commit `9c21cd24`: `supabase/migrations/20260910012454_commercial_generation_permits.sql:278` (finalize), `supabase/migrations/20260910012822_claim_generation_transport.sql` (claim), `supabase/security-review/functions.sql` (account_unlimited).
- Impact on a database built from this branch's migrations: `claimPermit` gets a non-OK response and returns `409 permit_refused` for every generation (`edge-handler.ts:876-878`, `index.ts:141-146`). `ocade_account_unlimited` throws inside `verifyJwt`, so every provider-key request returns 503 (`provider-keys/handler.ts:93-104`).
- Unverified: whether production already has these applied out of band.

### F2. High (availability; §3.2 hardening). The intelligence handler buffers an unauthenticated chunked body before any size or auth check

- `supabase/functions/ocade-intelligence/edge-handler.ts:738-742`: the only size check runs on `Content-Length`. If the header is absent, `Number(null)` is 0 and the check passes.
- `edge-handler.ts:849`: `await request.text()` reads the whole body with no cap.
- `edge-handler.ts:851-853`: the 24 MiB check runs only after the full read.
- `edge-handler.ts:866`: `verifyJwt` runs after the read. The `Origin` header is client-supplied, so any non-browser client can pass the origin gate.
- Repro (scratch script, not committed; `/tmp/claude-0/s/772623998184/scratchpad/integ/repro/repro-body.mjs`, run with Node 22.23 `--experimental-strip-types`): a 64 MiB stream with `Origin: https://ocade.in`, a bearer string, and no `Content-Length`. Result: `status 413`, `bytesReadFromClient 67108864`, `verifyJwtCalls 0`. The same body with a declared `Content-Length` returns 413 after pulling 1 MiB.
- The same handler's sibling `ocade-provider-keys/handler.ts:35-62` (`readBounded`) already stops reading at the cap. The fix is to reuse that pattern here.
- Still present on `origin/claude/nifty-meitner-6te08f` (`edge-handler.ts:849`).
- Unverified: the Supabase Edge runtime may cap request bodies upstream. That was not tested.

### F3. Medium (billing). Permit finalize ignores a non-2xx result

- `supabase/functions/ocade-intelligence/index.ts:157-175`: `finalizePermit` awaits `fetch` and never checks `response.ok`. A failed charge is silent, and the answer is still delivered.
- Fixed on `origin/claude/nifty-meitner-6te08f` (commit `ee764e33`, "check the permit finalize status and log a failed charge").

### F4. Medium (cost and abuse). Provider-key validation is not rate-limited per user

- `supabase/functions/ocade-provider-keys/handler.ts:72-79`: each authenticated POST calls the provider (`index.ts:37-49`) with the supplied key. Nothing limits how often one user can do this.
- Fixed on `origin/claude/nifty-meitner-6te08f` (commit `72172933`, "rate-limit provider-key validation per user").

### F5. Low (policy). New `OCADE_*` env var for non-secret config, and two sources of truth for the origin

- `supabase/functions/ocade-intelligence/index.ts:66-71`: reads `OCADE_ALLOWED_ORIGINS`. AGENTS.md rejects new `OCADE_*` env vars for non-secret config.
- `supabase/functions/ocade-provider-keys/handler.ts:14` and `:21` hardcode `https://ocade.in`. The two functions therefore disagree on the allowed origin.
- If the variable is unset, every intelligence call returns 403 (`edge-handler.ts:726-727`). No startup warning exists.

### F6. Low (docs). Stale comment on the body cap

- `supabase/functions/ocade-intelligence/edge-handler.ts:64`: "a megabyte of body". The constant at `:44` is `24 * 1_048_576` (24 MiB).

### F7. Info (intent unverified). Fixed per-answer charge

- `supabase/functions/ocade-intelligence/index.ts:172`: `p_cost_hundredths: 100` for every answer, regardless of length. The comment at `edge-handler.ts:61-70` describes a cost ceiling tied to output size. Confirm the intended billing unit.

## Checked, no defect found

- `ocade_cli/web_routers/files.py:600-676`: media proxy. The host allowlist is checked on every redirect hop, redirects are capped, the body is capped at 25 MiB while streaming, and the total time is bounded (`asyncio.timeout`). `asyncio` is imported at line 7.
- `approval/detection/patterns.py` (commit `748b5404`): the change is memoization only. The verification-artifact exemption (`:1680`, `:1810`) is unchanged.
- `tests/approval/test_approval.py` lost 42 lines in the same commit. Those tests were moved to `tests/approval/detection/test_verification_cleanup.py`, with the same cases. Not a removal.
- `tests/ocade_cli/backup/test_sqlite_copy.py`: `TestSafeCopyDb` and the `is_zeroed_sqlite_file` test were moved from `test_backup.py` (commit `999a7a1a`). Not a removal.
- Migrations on this branch (`supabase/migrations/20261207*.sql`): in each migration the `SECURITY DEFINER` count matches or is below the `search_path` count, and the functions reviewed carry `revoke ... from public, anon` (for example `ocade_revoke_my_computer` in `20261207191706_my_computers.sql`). The RPCs listed in F1 are absent, so they cannot be checked here.
- `.github/workflows/production-endpoints.yml`, `site-verification.yml`, `supabase-functions.yml`: `permissions: contents: read`; no `pull_request_target`; no secrets used in the reviewed workflows.
- `apps/account-portal`: no `innerHTML`, `insertAdjacentHTML` or `localStorage`.
- `supabase/functions/ocade-provider-keys/handler.ts:35-62` (`readBounded`) and `ocade-intelligence/provider-credentials.ts`: per-request credential state; no cross-request key leakage seen.
- `ocade_cli/update_cmd_git.py` and the 15 files in commit `58f8beab`: repo URLs changed from `Carcc/ocade-agent` to `CARCC-OCADE/OCADE-AGI`. This re-points `ocade update` and the official-repo allowlist. Intent is plausible; the owner should confirm the new repo is the intended update source.

## Coverage

Reviewed in depth: `supabase/functions/**`, `supabase/migrations/**` (privilege statements), `ocade_cli/web_routers/files.py`, `approval/detection/patterns.py` and its test moves, `.github/workflows/` (permissions and triggers), the `58f8beab` URL change.

Not reviewed: most of `apps/desktop` (about 175 files), `ui-tui/`, `skills/` and `optional-skills/` docs, `pm/`, most Python tests, `apps/account-portal/client.ts` and `worker.ts` beyond the grep checks, `apps/desktop/electron/updater/*`, and the full `main.ts` diff. These need a separate pass.

## Commands run

- `git cherry`, `git diff --stat`, `git merge-tree --write-tree` (pairwise and 3-way), `git grep`, `git log -S`.
- `/opt/node22/bin/node --experimental-strip-types repro-body.mjs` (F2 repro). Result shown above.
- No test suite run: the branch's test environment was not provisioned, and this review does not change code.
