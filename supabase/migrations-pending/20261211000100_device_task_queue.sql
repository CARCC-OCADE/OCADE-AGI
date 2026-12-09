-- Device task queue on public.jarvis_tasks.
--
-- Pending draft. Not applied to any Supabase project. Contract: supabase/contracts/ocade-device-tasks.md
--
-- The web app queues a task for one paired device by inserting a row with status 'queued', a
-- capability, a prompt and device_id. The companion lists, claims, and reports through the RPCs
-- below. The wire status 'handed_over' is stored as the existing 'taken_over'; the device never
-- writes 'waiting' or 'blocked', which stay web-owned.
--
-- Access: the four RPCs are service-role only (the edge function). Devices never touch the table.

-- 1. Statuses and columns ---------------------------------------------------------------------

ALTER TABLE public.jarvis_tasks DROP CONSTRAINT IF EXISTS jarvis_tasks_status_check;
ALTER TABLE public.jarvis_tasks ADD CONSTRAINT jarvis_tasks_status_check CHECK (
  status IN ('running', 'waiting', 'taken_over', 'stopped', 'blocked', 'failed', 'completed',
             'queued', 'claimed', 'denied')
);

ALTER TABLE public.jarvis_tasks ADD COLUMN IF NOT EXISTS capability text;
ALTER TABLE public.jarvis_tasks ADD COLUMN IF NOT EXISTS prompt text;
ALTER TABLE public.jarvis_tasks ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE public.jarvis_tasks ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

-- device_id is deliberately not required here: it is ON DELETE SET NULL, and a required column
-- would turn a device deletion into a constraint failure.
ALTER TABLE public.jarvis_tasks DROP CONSTRAINT IF EXISTS jarvis_tasks_device_queue_shape;
ALTER TABLE public.jarvis_tasks ADD CONSTRAINT jarvis_tasks_device_queue_shape CHECK (
  (capability IS NULL OR length(btrim(capability)) BETWEEN 1 AND 64)
  AND (prompt IS NULL OR length(prompt) BETWEEN 1 AND 16000)
  AND (reason IS NULL OR length(reason) <= 500)
  AND (status NOT IN ('queued', 'claimed', 'denied') OR (capability IS NOT NULL AND prompt IS NOT NULL))
);

-- 2. One open task per device, including a claimed one; a queue index for listing ----------------

DROP INDEX IF EXISTS public.jarvis_tasks_one_open_per_device;
CREATE UNIQUE INDEX jarvis_tasks_one_open_per_device ON public.jarvis_tasks (device_id)
  WHERE device_id IS NOT NULL AND status IN ('claimed', 'running', 'waiting', 'taken_over');
CREATE INDEX IF NOT EXISTS jarvis_tasks_device_queue_idx ON public.jarvis_tasks (device_id, created_at)
  WHERE status = 'queued';

-- 3. Finished timestamp: 'denied' is terminal -------------------------------------------------

CREATE OR REPLACE FUNCTION public.jarvis_task_frame_is_temporary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('stopped', 'blocked', 'failed', 'completed', 'denied') THEN
    NEW.live_frame := NULL;
    NEW.finished_at := COALESCE(NEW.finished_at, now());
  ELSE
    NEW.finished_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- 4. Authenticate a device token (hash in, device out) -------------------------------------------
-- Revoked devices and devices with no account are refused. last_seen_at is written at most once a
-- minute, so a polling companion does not write on every call.

CREATE OR REPLACE FUNCTION public.ocade_device_authenticate(p_token_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v public.jarvis_devices%ROWTYPE;
BEGIN
  SELECT d.* INTO v
    FROM public.jarvis_device_tokens AS t
    JOIN public.jarvis_devices AS d ON d.id = t.device_id
   WHERE t.token_hash = p_token_hash AND d.revoked_at IS NULL AND d.user_id IS NOT NULL;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v.last_seen_at IS NULL OR v.last_seen_at < now() - INTERVAL '60 seconds' THEN
    UPDATE public.jarvis_devices SET last_seen_at = now() WHERE id = v.id;
  END IF;

  RETURN jsonb_build_object('device_id', v.id, 'user_id', v.user_id);
END;
$$;

-- 5. List queued tasks for this device, oldest first, at most 20 ---------------------------------

CREATE OR REPLACE FUNCTION public.ocade_device_list_tasks(p_device_id uuid, p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
BEGIN
  RETURN COALESCE((
    SELECT jsonb_agg(
             jsonb_build_object('id', q.id, 'capability', q.capability, 'prompt', q.prompt, 'created_at', q.created_at)
             ORDER BY q.created_at, q.id)
      FROM (
        SELECT t.id, t.capability, t.prompt, t.created_at
          FROM public.jarvis_tasks AS t
         WHERE t.device_id = p_device_id AND t.user_id = p_user_id AND t.status = 'queued'
         ORDER BY t.created_at, t.id
         LIMIT 20
      ) AS q
  ), '[]'::jsonb);
END;
$$;

-- 6. Claim: queued -> claimed, atomically -------------------------------------------------------
-- {claimed: true} when this call won. {claimed: false} when the task is not queued for this device.
-- {claimed: false, error: device_busy} when the device already holds another open task.

CREATE OR REPLACE FUNCTION public.ocade_device_claim_task(p_device_id uuid, p_user_id uuid, p_task_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_rows integer := 0;
BEGIN
  BEGIN
    UPDATE public.jarvis_tasks
       SET status = 'claimed', claimed_at = now()
     WHERE id = p_task_id AND device_id = p_device_id AND user_id = p_user_id AND status = 'queued';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('claimed', false, 'error', 'device_busy');
  END;

  RETURN jsonb_build_object('claimed', v_rows = 1);
END;
$$;

-- 7. Report: one guarded transition, or a classified refusal -------------------------------------
-- p_status is the stored status (the edge function maps handed_over to taken_over).
-- Outcomes: ok | not_found | status_locked | invalid_transition.
-- stopped and taken_over are sticky: any device report on them is status_locked. A 'waiting' task is
-- one the web app paused; the device may still resume or finish it.

CREATE OR REPLACE FUNCTION public.ocade_device_report_task(
  p_device_id uuid,
  p_user_id uuid,
  p_task_id uuid,
  p_status text,
  p_reason text,
  p_result text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  v_current text;
BEGIN
  SELECT t.status INTO v_current
    FROM public.jarvis_tasks AS t
   WHERE t.id = p_task_id AND t.device_id = p_device_id AND t.user_id = p_user_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  IF v_current IN ('stopped', 'taken_over') THEN
    RETURN jsonb_build_object('outcome', 'status_locked');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('queued', 'denied'),
      ('claimed', 'running'), ('claimed', 'failed'), ('claimed', 'stopped'), ('claimed', 'taken_over'),
      ('running', 'running'), ('running', 'completed'), ('running', 'failed'), ('running', 'stopped'),
      ('running', 'taken_over'),
      ('waiting', 'running'), ('waiting', 'completed'), ('waiting', 'failed'), ('waiting', 'stopped'),
      ('waiting', 'taken_over')
    ) AS m(from_status, to_status)
    WHERE m.from_status = v_current AND m.to_status = p_status
  ) THEN
    RETURN jsonb_build_object('outcome', 'invalid_transition');
  END IF;

  UPDATE public.jarvis_tasks
     SET status = p_status,
         reason = COALESCE(p_reason, reason),
         result = COALESCE(p_result, result)
   WHERE id = p_task_id;

  RETURN jsonb_build_object('outcome', 'ok', 'status', p_status);
END;
$$;

-- 8. Grants: service role only ------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.ocade_device_authenticate(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_device_list_tasks(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_device_claim_task(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ocade_device_report_task(uuid, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_device_authenticate(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ocade_device_list_tasks(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.ocade_device_claim_task(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.ocade_device_report_task(uuid, uuid, uuid, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.jarvis_task_frame_is_temporary() FROM PUBLIC, anon, authenticated;
