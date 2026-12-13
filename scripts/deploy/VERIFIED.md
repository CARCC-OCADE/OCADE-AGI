# Deploy scripts and config verification

Base: `781765a7`. Checked statically against the files, the Cloudflare docs, and the
wrangler 4.x CLI help (`npx wrangler@4`, resolved to 4.173.1). No deploy, upload, or
Cloudflare write was run. No file in scope was changed.

Scope: `apps/customer-web/wrangler.jsonc`, `apps/account-portal/wrangler.jsonc`,
`scripts/deploy/{_common,preview,promote,rollback,verify}.sh`, `.github/workflows/deploy-site.yml`.

## Summary

| Check | Result |
|---|---|
| 1. Wrangler flags valid for the CLI | Pass. Every flag used exists in wrangler 4.173.1. No invalid flag found. |
| 1b. Output parsing | **Bug found and fixed.** `wrangler deployments list --json` prints oldest first, so `_common.sh` read the oldest deployment as "live". Now selects the newest by `created_on`. |
| 2. `ocade.in/` route scope | Answered: matches only the root path. |
| 3. No R2 or KV delete or empty | Pass. No R2 or KV command in scope. |
| 4. `preview_urls` and `workers_dev` false | Pass for account-portal. customer-web sets neither key (see below). |

## 1. Wrangler flags

| Where | Invocation | Verified against |
|---|---|---|
| `preview.sh:23` | `wrangler versions upload --keep-vars` | `versions upload` help: `--keep-vars` |
| `preview.sh:20`, `_common.sh` | `WRANGLER_OUTPUT_FILE_PATH` (ND-JSON); reads `version-upload` entries and their `version_id` | CLI source (`wrangler-dist/cli.js`: `writeOutput({type: "version-upload", ..., version_id})`) and Cloudflare docs |
| `_common.sh:37` | `wrangler deployments list --name ... --json` | `deployments list` help: `--name`, `--json` |
| `promote.sh:36` | `wrangler versions deploy "<id>@100%" -y` | `versions deploy` help: `[version-specs]` shorthand `<id>@<pct>`, `-y, --yes` |
| `rollback.sh:27` | `wrangler rollback <id> --message "..."` | `rollback` help: `[version-id]`, `-m, --message` |
| `_common.sh:28,30` | `--config <path>` before the subcommand | `deployments list --help` accepts `-c, --config` with `--config <abs path>` placed before the subcommand |

Ordering finding (`deployments list --json`): CLI source
(`wrangler-dist/cli.js`, `versionsDeploymentsListHandler`) runs
`.sort((a, b) => a.created_on.localeCompare(b.created_on))` before `JSON.stringify`, so the
output is oldest first. The previous `data[0]` therefore picked the oldest of the ten most
recent deployments. Effect: `promote.sh` would record and compare against a stale version,
and `rollback.sh` would target it. Fixed in `_common.sh`: the live deployment is the one with
the greatest `created_on`, and a missing `created_on` fails closed. Tested by stubbing
`wrangler`: oldest-first input returns the newest version, split output and missing
`created_on` both fail.

Version pinning: `apps/account-portal/package.json` has no wrangler dependency, and no
wrangler entry exists in `pnpm-lock.yaml`. `_common.sh` therefore falls back to
`npx --yes wrangler@4`, which resolves to the latest 4.x at run time. The comment there
("so the CLI matches the lockfile") is not accurate for this app. Flags were checked only
against 4.173.1, the version `wrangler@4` resolves to today. Not changed here. Pinning
wrangler as a devDependency of `apps/account-portal`, with a regenerated lockfile, is a
separate change.

## 2. Route pattern `ocade.in/`

Cloudflare Workers routes documentation: "The simplest possible route pattern you can have
is `example.com`, which would match `http://example.com/` and `https://example.com/`, and
nothing else. As with a URL, there is an implied path of `/` if you do not specify one."
A path only matches beyond `/` when it ends with `*`.

Answer: `ocade.in/` without a wildcard matches only the root path, over both `http://` and
`https://`. Route matching covers the whole request URL including the query string, and only
a trailing `*` matches URLs with query parameters. So `ocade.in/` does not match `/?utm=x`
either.

Routes in scope: `apps/account-portal/wrangler.jsonc:15` has `ocade.in/account/*`. The docs
say `path*` matches all suffixes of the path, so this matches `/account/` and everything
under it. The docs do not state whether `/account` without a trailing slash matches. Treat
that as unverified. `apps/customer-web/wrangler.jsonc` defines no routes.

## 3. R2 and KV deletion

Searched `scripts/deploy/*` and `.github/workflows/deploy-site.yml` for r2, kv, bucket,
namespace, delete, and empty. Results:

- No wrangler R2 or KV command in any file. Neither `ocade-private-models` nor
  `ocade-releases` is referenced.
- The only deletions are `rm -rf "$output_dir"` (`preview.sh:19`, a temp dir) and
  `find _asset_retention ... -delete` (`deploy-site.yml:233-234`, a local Actions cache).

Also noted: rollback is blocked if a target version binds an R2, KV, or queue resource that
no longer exists (Cloudflare rollbacks doc). That is a block, not a deletion. The
account-portal Worker has only plain-text vars and no R2 or KV binding.

## 4. `preview_urls` and `workers_dev`

- `apps/account-portal/wrangler.jsonc:13-14`: `"workers_dev": false` and
  `"preview_urls": false`. Both are documented top-level keys. Pass.
- `apps/customer-web/wrangler.jsonc`: neither key is set. Not changed. Wrangler defaults
  apply. The config reference lists `workers_dev` default `true`. Since wrangler 4.44,
  preview URLs follow `workers_dev` when unset. No script in scope deploys this Worker
  (`ocade-web`). Owner decision: if it must not be public on workers.dev, add
  `"workers_dev": false` and `"preview_urls": false`. That is a live-config change, so it
  was not made here.

## Other observations

- `current_production_version` in `_common.sh` now takes the newest entry of
  `deployments list --json` by `created_on`, not `data[0]` (see the ordering finding above).
  It fails closed on split or unreadable output.
- `rollback` can target only the 100 most recent versions. The script comment already says so.
