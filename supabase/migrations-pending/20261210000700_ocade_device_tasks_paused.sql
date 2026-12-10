-- ocade-device-tasks owner controls: adds 'paused' to the task status set so the website's Pause and
-- Resume (POST /control) have a status the device can read with GET /tasks/{id}.
-- Pending draft; not applied anywhere. Depends on 20261210000200_ocade_device_tasks.sql.
-- Widening a CHECK only admits more rows, so existing rows stay valid.

ALTER TABLE public.ocade_device_tasks DROP CONSTRAINT IF EXISTS ocade_device_tasks_status_check;
ALTER TABLE public.ocade_device_tasks ADD CONSTRAINT ocade_device_tasks_status_check CHECK (
  status IN ('queued', 'claimed', 'running', 'paused', 'completed', 'failed', 'denied', 'stopped', 'handed_over')
);
