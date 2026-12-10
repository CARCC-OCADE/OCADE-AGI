-- Reverses 20261210000700_ocade_device_tasks_paused.sql. A paused task has no status in the narrower
-- set, so it becomes 'stopped' (the owner's terminal stop) before the constraint is restored.
UPDATE public.ocade_device_tasks SET status = 'stopped', updated_at = now() WHERE status = 'paused';

ALTER TABLE public.ocade_device_tasks DROP CONSTRAINT IF EXISTS ocade_device_tasks_status_check;
ALTER TABLE public.ocade_device_tasks ADD CONSTRAINT ocade_device_tasks_status_check CHECK (
  status IN ('queued', 'claimed', 'running', 'completed', 'failed', 'denied', 'stopped', 'handed_over')
);
