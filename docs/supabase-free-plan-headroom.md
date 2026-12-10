# Supabase free plan headroom: project sazhgaisyhkdbrooycdv

Snapshot taken 2026-12-09 with read-only SELECT queries only. No DDL, no writes. No emails, user IDs or keys are recorded here.

## Free plan limits

Verified against the Supabase org billing docs and pricing page:

- Database size: 500 MB per project
- File storage: 1 GB
- Monthly active users: 50,000
- Realtime peak connections: 200 (the only connection limit listed; no database connection cap is stated)

Sources: https://supabase.com/docs/guides/platform/org-based-billing and https://supabase.com/pricing

## Measured usage

| Resource | Used | Free limit | Used % | Headroom |
|---|---|---|---|---|
| Database size (`pg_database_size`) | 20,851,859 bytes (about 20 MB) | 500 MB | about 4.2% | about 479 MB |
| Storage (`storage.objects` size sum) | 0 objects, 0 bytes | 1 GB | 0% | about 1 GB |
| MAU (sign-ins in last 30 days) | 0 | 50,000 | 0% | 50,000 |
| Total registered users (`auth.users`) | 6 | n/a | n/a | n/a |
| Current DB connections | 13 of 60 max | n/a (no free-plan cap stated) | about 22% of max_connections | 47 |

Notes on the measurements:

- MAU is an estimate from `auth.users.last_sign_in_at` within 30 days. The billing counter may differ.
- Storage bytes come from `storage.objects.metadata->>'size'`. The table is empty.

## Largest tables by total size

| Schema | Table | Size |
|---|---|---|
| public | ocade_generation_permits | 1080 kB |
| public | jarvis_activity | 440 kB |
| supabase_migrations | schema_migrations | 384 kB |
| public | jarvis_tasks | 288 kB |
| public | ocade_messages | 280 kB |
| auth | users | 264 kB |
| public | jarvis_devices | 232 kB |
| auth | refresh_tokens | 176 kB |
| storage | objects | 152 kB |
| auth | one_time_tokens | 144 kB |

## Other checks

- Storage buckets: 2
- pg_cron: not installed (absent from `pg_extension`)
- Installed extensions: pg_stat_statements 1.11, pg_trgm 1.6, pgcrypto 1.3, plpgsql 1.0, supabase_vault 0.3.1, uuid-ossp 1.1

## Headroom summary

The project is far below every free plan limit checked. Database size is the tightest at about 4% used. Storage, MAU and connections are effectively unused at this snapshot. Re-measure before relying on these numbers for capacity planning, since they reflect a single point in time.
