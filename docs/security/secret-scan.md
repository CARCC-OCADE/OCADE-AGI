# Secret scan: claude/cool-carson-2yhcaz

Read-only scan. Scope: tracked working tree (26,098 files, binaries skipped) and the commit range `9f6242b8..HEAD` (9 commits, `git log -p`, added lines only).

Values are shown as the first 6 characters followed by `***`. Verdicts are from format checks (key shape, checksum, fake-marker words, entropy) and context, not from live API calls.

## Summary

- No live credential was found. Every candidate is a placeholder, a test fixture, a documentation example, or a public client-side key.
- Supabase: one distinct project ref appears across the tree and range (`sazhga***`, 147 occurrences). It is the production project named in `supabase/README.md` and `docs/security/auth-verification.md`. No other ref was found.
- Cloudflare: no account id found (no 32-hex value in account context).
- Commit range: 9 commits, no new real secret. Hits are SQL `service_role` role names and fixtures in `apps/site` and `apps/companion` tests.

## Findings by class

| Class | Raw hits (tree) | Distinct values | Verdict |
|---|---|---|---|
| `sk-` / `sk-ant-` / `sk-proj-` | ~990 | ~560 | Placeholder or test fixture. No Anthropic `api03` full-length key (108 chars, ends `AA`). No OpenAI legacy `T3BlbkFJ` marker. `sk-proj-` values are 30–48 chars, far short of real keys. Examples: `agent/redact.py:888` (`sk-pro***`, docstring), `scripts/iso-certify.py:128` (`sk-synt***`, synthetic). |
| AWS `AKIA` | 12 | 4 | Placeholder. All four carry fake markers (`AKIAIO***` is the AWS documented example). Example: `tests/agent/test_bedrock_integration.py:92`. |
| GitHub `ghp_`/`gho_`/`ghs_` | 16 | 3 | Placeholder. All three fail the GitHub CRC32 checksum. Example: `tests/ocade_cli/test_approvals_suggest.py:186` (`ghp_16***`). |
| Slack `xox` | ~37 | ~20 | Placeholder. None has the numeric `xoxb-<digits>-<digits>` structure. Docs use word placeholders. Examples: `website/docs/user-guide/messaging/slack.md:965` (`xoxb-wo***`), `evals/slack_stream_wire_contract.py:74` (`xoxb-wi***`). |
| JWT (`eyJhbGci`) | 3 | 3 | Placeholder. `tests/gateway/test_session_results.py:7` is the public jwt.io sample (payload `sub:1234567890`). Others are synthetic `cGF5bG9hZA` fixtures. |
| Private key block | ~13 | ~13 | Test fixture. Bodies are literal `fake`, `test-inline-fixture` or synthetic base64. Example: `tests/agent/test_redact.py:1858`. |
| `service_role` | 234 (tree and range) | 1 | Expected. SQL role names in grants and function bodies in `supabase/` migrations and snapshot. No JWT carrying a `service_role` claim. |
| Password, token, secret literal | ~2,400 | many | Overwhelmingly test or doc values (`"secret"`, `"token"`, `"device-token"`). Non-test code hits are identifiers or labels, such as `ocade_cli/auth.py:2130` (`get_ap***`), `ocade_cli/cli_config_load.py:108` (`AUXI***`), and `website/docs/user-guide/features/subscription-proxy.md:127` (`unus***`). |

## Items needing a human decision

1. `website/docusaurus.config.ts:313`: `apiKey: '9629ec***'` with `appId: '2JLBVEYZN5'`. This is an Algolia DocSearch key. Real value, but client-side by design. Confirm it is search-only in the Algolia dashboard.
2. `supabase/README.md:3` and `docs/security/auth-verification.md:1`: project ref `sazhga***` is committed in docs. Not a secret, but it identifies the production project. Confirm this is the "known public" ref.
3. `.env.example`: values are placeholders (`your_..._here`) or empty. No action.

## Method

- Pattern set: `sk-`, `AIza`, `eyJhbGci`, `AKIA`, `gh[pousr]_`, `xox[abprs]-`, `service_role`, PEM headers, `password|secret|token|api_key ... = "literal"`, Supabase `*.supabase.co` hosts, Cloudflare account-id context, and bare 32-hex.
- Verdicts: fake-marker words, repeated characters, entropy, and per-format checks (GitHub CRC32, Anthropic and OpenAI length, AWS example suffix).
- Sensitive filenames (`.env`, `*.pem`, `*.key`, `id_rsa`, `*.p12`): only `.env.example` is tracked.
- Not scanned: `.claude/worktrees/*` (other worktrees), git history outside the range, and binary files.
