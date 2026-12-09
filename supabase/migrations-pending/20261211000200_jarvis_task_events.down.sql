-- Reverses 20261211000200_jarvis_task_events.sql. Pending draft; not applied anywhere.
-- Refuses to run while progress events exist: they are the owner's task output, so dropping them is
-- a decision for a person. Delete the tasks, or accept the loss deliberately, before reversing.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.jarvis_task_events) THEN
    RAISE EXCEPTION 'task progress events exist; resolve them before reversing this migration';
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.ocade_device_append_task_event(uuid, uuid, uuid, integer, text, text);
DROP TABLE IF EXISTS public.jarvis_task_events;
DROP FUNCTION IF EXISTS public.jarvis_task_events_are_append_only();
