-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910004404
-- name: status_incidents_and_maintenance
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_status_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  component_ids text[] NOT NULL DEFAULT '{}',
  kind text NOT NULL CHECK (kind IN ('incident', 'maintenance')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  impact text NOT NULL CHECK (impact IN ('degraded', 'outage', 'maintenance')),
  state text NOT NULL DEFAULT 'investigating'
    CHECK (state IN ('scheduled', 'investigating', 'identified', 'monitoring', 'resolved')),
  started_at timestamptz NOT NULL DEFAULT now(),
  scheduled_end timestamptz,
  resolved_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_status_incidents_resolution CHECK (
    (state = 'resolved') = (resolved_at IS NOT NULL)
  ),
  CONSTRAINT ocade_status_incidents_window CHECK (
    scheduled_end IS NULL OR scheduled_end > started_at
  ),
  CONSTRAINT ocade_status_incidents_resolved_after_start CHECK (
    resolved_at IS NULL OR resolved_at >= started_at
  )
);

CREATE INDEX IF NOT EXISTS ocade_status_incidents_time_idx
  ON public.ocade_status_incidents (started_at DESC);

CREATE TABLE IF NOT EXISTS public.ocade_status_incident_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id uuid NOT NULL
    REFERENCES public.ocade_status_incidents(id) ON DELETE CASCADE,
  state text NOT NULL
    CHECK (state IN ('scheduled', 'investigating', 'identified', 'monitoring', 'resolved')),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ocade_status_incident_updates_incident_idx
  ON public.ocade_status_incident_updates (incident_id, created_at);

ALTER TABLE public.ocade_status_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_status_incident_updates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocade_status_incidents_public_read ON public.ocade_status_incidents;
CREATE POLICY ocade_status_incidents_public_read
  ON public.ocade_status_incidents FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS ocade_status_incident_updates_public_read
  ON public.ocade_status_incident_updates;
CREATE POLICY ocade_status_incident_updates_public_read
  ON public.ocade_status_incident_updates FOR SELECT TO anon, authenticated
  USING (true);

REVOKE ALL ON TABLE public.ocade_status_incidents FROM anon, authenticated;
REVOKE ALL ON TABLE public.ocade_status_incident_updates FROM anon, authenticated;
GRANT SELECT ON TABLE public.ocade_status_incidents TO anon, authenticated;
GRANT SELECT ON TABLE public.ocade_status_incident_updates TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.ocade_open_status_incident(
  p_kind text,
  p_title text,
  p_impact text,
  p_component_ids text[],
  p_body text,
  p_started_at timestamptz DEFAULT NULL,
  p_scheduled_end timestamptz DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
  opening_state text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an administrator may publish an incident.';
  END IF;
  PERFORM public.ocade_require_recent_strong_auth('publishing to the status page');

  opening_state := CASE WHEN p_kind = 'maintenance' THEN 'scheduled' ELSE 'investigating' END;

  INSERT INTO public.ocade_status_incidents (
    component_ids, kind, title, impact, state, started_at, scheduled_end, created_by
  )
  VALUES (
    COALESCE(p_component_ids, '{}'),
    p_kind,
    btrim(p_title),
    p_impact,
    opening_state,
    COALESCE(p_started_at, now()),
    p_scheduled_end,
    auth.uid()
  )
  RETURNING id INTO new_id;

  INSERT INTO public.ocade_status_incident_updates (incident_id, state, body, created_by)
  VALUES (new_id, opening_state, btrim(p_body), auth.uid());

  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ocade_post_status_incident_update(
  p_incident_id uuid,
  p_state text,
  p_body text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target public.ocade_status_incidents;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an administrator may update an incident.';
  END IF;
  PERFORM public.ocade_require_recent_strong_auth('updating the status page');

  SELECT * INTO target FROM public.ocade_status_incidents
   WHERE id = p_incident_id FOR UPDATE;
  IF target.id IS NULL THEN
    RAISE EXCEPTION 'That incident does not exist.';
  END IF;
  IF target.state = 'resolved' THEN
    RAISE EXCEPTION 'That incident is resolved. Open a new one if it has recurred.';
  END IF;

  INSERT INTO public.ocade_status_incident_updates (incident_id, state, body, created_by)
  VALUES (p_incident_id, p_state, btrim(p_body), auth.uid());

  UPDATE public.ocade_status_incidents
     SET state = p_state,
         resolved_at = CASE WHEN p_state = 'resolved' THEN now() ELSE NULL END,
         updated_at = now()
   WHERE id = p_incident_id;

  RETURN 1;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_open_status_incident(
  text, text, text, text[], text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_post_status_incident_update(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_open_status_incident(
  text, text, text, text[], text, timestamptz, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_post_status_incident_update(uuid, text, text)
  TO authenticated;