-- Cover the actor foreign keys used when an auth user is removed or anonymized.
-- Additive only: customer records, privileges and RLS policies are untouched.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create index if not exists ocade_service_control_events_changed_by_idx
  on public.ocade_service_control_events (changed_by);
create index if not exists ocade_service_controls_changed_by_idx
  on public.ocade_service_controls (changed_by);
create index if not exists ocade_usage_adjustments_actor_idx
  on public.ocade_usage_adjustments (actor);
