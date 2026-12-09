-- Reverses 20261211000100_device_task_queue.sql. Pending draft; not applied anywhere.
-- Refuses to run while device queue rows exist: restoring the old status set would otherwise fail
-- or silently rewrite them. Finish or delete those tasks first.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.jarvis_tasks WHERE status IN ('queued', 'claimed', 'denied')) THEN
    RAISE EXCEPTION 'device task queue rows exist; resolve them before reversing this migration';
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.ocade_device_report_task(uuid, uuid, uuid, text, text, text);
DROP FUNCTION IF EXISTS public.ocade_device_claim_task(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public.ocade_device_list_tasks(uuid, uuid);
DROP FUNCTION IF EXISTS public.ocade_device_authenticate(text);

-- Original trigger body, from 20260926063648_ocade_jarvis_web.sql.
CREATE OR REPLACE FUNCTION public.jarvis_task_frame_is_temporary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('stopped', 'blocked', 'failed', 'completed') THEN
    NEW.live_frame := NULL;
    NEW.finished_at := COALESCE(NEW.finished_at, now());
  ELSE
    NEW.finished_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP INDEX IF EXISTS public.jarvis_tasks_device_queue_idx;
DROP INDEX IF EXISTS public.jarvis_tasks_one_open_per_device;
CREATE UNIQUE INDEX jarvis_tasks_one_open_per_device ON public.jarvis_tasks (device_id)
  WHERE device_id IS NOT NULL AND status IN ('running', 'waiting', 'taken_over');

ALTER TABLE public.jarvis_tasks DROP CONSTRAINT IF EXISTS jarvis_tasks_device_queue_shape;
ALTER TABLE public.jarvis_tasks DROP COLUMN IF EXISTS claimed_at;
ALTER TABLE public.jarvis_tasks DROP COLUMN IF EXISTS reason;
ALTER TABLE public.jarvis_tasks DROP COLUMN IF EXISTS prompt;
ALTER TABLE public.jarvis_tasks DROP COLUMN IF EXISTS capability;

ALTER TABLE public.jarvis_tasks DROP CONSTRAINT IF EXISTS jarvis_tasks_status_check;
ALTER TABLE public.jarvis_tasks ADD CONSTRAINT jarvis_tasks_status_check CHECK (
  status IN ('running', 'waiting', 'taken_over', 'stopped', 'blocked', 'failed', 'completed')
);
