# Cloudflare readiness (read-only check)

Account: `<account-owner>'s Account` (owner email redacted) (id `00d35d868eb1c8ec6fd9c862f9d1bfb8`).
Method: GET requests only (Cloudflare MCP `execute`, Developer Platform list tools). Nothing was created, updated, deleted or uploaded.

## R2 buckets

| Bucket | Created | Location | Present |
|---|---|---|---|
| `ocade-releases` | 2026-12-05 | OC | yes |
| `ocade-private-models` | 2026-09-16 | APAC | yes |

Object counts were not collected (not cheap to obtain through these read endpoints).

## Workers

| Worker | Modified | Present |
|---|---|---|
| `ocade-web` | 2026-11-30 | yes |
| `ocade-account` | 2026-12-07 | yes |
| `ocade-oauth-metadata` | 2026-12-06 | yes |
| `ocade-in-site` | n/a | no (not in the account's Worker list) |

## Routes on zone `ocade.in`

Zone id `8b3700c04da68b6f9198c6b4618a62d1`, in the same account.

| Pattern | Worker |
|---|---|
| `ocade.in/*` | `ocade-web` |
| `www.ocade.in/*` | `ocade-web` |
| `ocade.in/account/*` | `ocade-account` |
| `ocade.in/oauth/client-metadata.json` | `ocade-oauth-metadata` |

Note: the more specific routes (`/account/*`, `/oauth/client-metadata.json`) take precedence over the catch-all `ocade.in/*`.
