# Production database migrations

These are additive changes to OCADE's existing production database,
`sazhgaisyhkdbrooycdv`. Its prior migration history predates this checkout;
this directory is not a complete schema for bootstrapping a new project.

Create files with `supabase migration new <name>`. Review the SQL and target
before applying it. Never link production to `auyapercxxptziyngycx`.
The 2026-12-06 actor-index migration was prepared for the three foreign keys
identified by the production performance advisor. It changes no records,
privileges, policies or secret values and uses short lock/statement deadlines.

After applying a migration, verify its catalog state and rerun the Supabase
security and performance advisors. Any removal of obsolete structures requires
a verified recoverable backup, dependency/data review and a working replacement.

The committed migration timestamp matches the independently read production
migration-history version `20261206100231` after application through the
connected Supabase migration tool.
