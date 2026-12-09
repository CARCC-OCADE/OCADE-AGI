-- Device progress events for public.jarvis_tasks (append-only).
--
-- Pending draft. Not applied to any Supabase project. Contract: supabase/contracts/ocade-device-tasks.md
--
-- The companion posts progress lines for a task it holds ('tool', 'message', 'status') through the
-- ocade_device_append_task_event RPC, which the edge function calls with the service role. The RPC
-- scopes the write to the device that holds the task and to its owner, and refuses writes once the
-- task is stopped or taken over. The website reads its own user's events through RLS. Nothing else
-- writes the table: no anon grant, and no insert, update or delete grant to authenticated.
--
-- Events are append-only: a trigger refuses UPDATE. DELETE is not blocked, because deleting a task
-- cascades to its events.

-- 1. Table ------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.jarvis_task_events (
  task_id uuid NOT NULL REFERENCES public.jarvis_tasks(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  kind text NOT NULL,
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, seq),
  CONSTRAINT jarvis_task_events_seq_check CHECK (seq >= 1),
  CONSTRAINT jarvis_task_events_kind_check CHECK (kind IN ('tool', 'message', 'status')),
  CONSTRAINT jarvis_task_events_text_check CHECK (length(text) BETWEEN 1 AND 2000)
);

-- 2. Append-only ------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.jarvis_task_events_are_append_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
BEGIN
  RAISE EXCEPTION 'task progress events are append-only' USING ERRCODE = 'check_violation';
END;
$$;
REVOKE ALL ON FUNCTION public.jarvis_task_events_are_append_only() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS jarvis_task_events_append_only ON public.jarvis_task_events;
CREATE TRIGGER jarvis_task_events_append_only
BEFORE UPDATE ON public.jarvis_task_events
FOR EACH ROW EXECUTE FUNCTION public.jarvis_task_events_are_append_only();

-- 3. Access: owner reads through RLS; only the service role writes ------------------------------------

ALTER TABLE public.jarvis_task_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.jarvis_task_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.jarvis_task_events TO authenticated;
GRANT SELECT, INSERT ON TABLE public.jarvis_task_events TO service_role;

DROP POLICY IF EXISTS jarvis_task_events_own ON public.jarvis_task_events;
CREATE POLICY jarvis_task_events_own ON public.jarvis_task_events FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.jarvis_tasks AS t
     WHERE t.id = jarvis_task_events.task_id AND t.user_id = (SELECT auth.uid())
  ));

-- 4. Append one event: scoped, idempotent on (task, seq), monotonic per task ----------------------
-- Outcomes: ok (duplicate false when written, true when an identical event already holds this seq),
-- not_found (no such task, or one this device did not claim: claimed_at is set only by the claim
-- RPC), status_locked (stopped or taken_over), invalid_transition (finished: completed, failed or
-- denied), seq_conflict (the seq holds a different event), seq_out_of_order (at or below the task's
-- highest seq). The task row is locked for the call, so two writers cannot interleave.

CREATE OR REPLACE FUNCTION public.ocade_device_append_task_event(
  p_device_id uuid,
  p_user_id uuid,
  p_task_id uuid,
  p_seq integer,
  p_kind text,
  p_text text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_status text;
  v_kind text;
  v_text text;
  v_max integer;
BEGIN
  SELECT t.status INTO v_status
    FROM public.jarvis_tasks AS t
   WHERE t.id = p_task_id AND t.device_id = p_device_id AND t.user_id = p_user_id
     AND t.claimed_at IS NOT NULL
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  IF v_status IN ('stopped', 'taken_over') THEN
    RETURN jsonb_build_object('outcome', 'status_locked');
  END IF;

  IF v_status NOT IN ('claimed', 'running', 'waiting') THEN
    RETURN jsonb_build_object('outcome', 'invalid_transition');
  END IF;

  SELECT e.kind, e.text INTO v_kind, v_text
    FROM public.jarvis_task_events AS e
   WHERE e.task_id = p_task_id AND e.seq = p_seq;
  IF FOUND THEN
    IF v_kind = p_kind AND v_text = p_text THEN
      RETURN jsonb_build_object('outcome', 'ok', 'seq', p_seq, 'duplicate', true);
    END IF;
    RETURN jsonb_build_object('outcome', 'seq_conflict');
  END IF;

  SELECT max(e.seq) INTO v_max
    FROM public.jarvis_task_events AS e
   WHERE e.task_id = p_task_id;
  IF v_max IS NOT NULL AND p_seq <= v_max THEN
    RETURN jsonb_build_object('outcome', 'seq_out_of_order');
  END IF;

  INSERT INTO public.jarvis_task_events (task_id, seq, kind, text)
  VALUES (p_task_id, p_seq, p_kind, p_text);

  RETURN jsonb_build_object('outcome', 'ok', 'seq', p_seq, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_device_append_task_event(uuid, uuid, uuid, integer, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_device_append_task_event(uuid, uuid, uuid, integer, text, text)
  TO service_role;
