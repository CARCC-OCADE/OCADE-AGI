-- ocade-device-tasks: a queue of tasks for one paired device, separate from the web app's jarvis_tasks.
-- jarvis_tasks models conversation-bound runs (conversation_id NOT NULL, a web status set and one open
-- task per device), so it cannot hold the companion's queue without altering its constraints.
-- Additive only. Service role only: no anon or authenticated grants and no policies.

CREATE TABLE IF NOT EXISTS public.ocade_device_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.jarvis_devices(id) ON DELETE CASCADE,
  capability text NOT NULL,
  prompt text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ocade_device_tasks_capability_check CHECK (char_length(capability) BETWEEN 1 AND 64),
  CONSTRAINT ocade_device_tasks_prompt_check CHECK (char_length(prompt) BETWEEN 1 AND 16000),
  CONSTRAINT ocade_device_tasks_status_check CHECK (
    status IN ('queued', 'claimed', 'running', 'completed', 'failed', 'denied', 'stopped', 'handed_over')
  ),
  CONSTRAINT ocade_device_tasks_reason_check CHECK (reason IS NULL OR char_length(reason) <= 500)
);

CREATE INDEX IF NOT EXISTS ocade_device_tasks_queue_idx
  ON public.ocade_device_tasks (device_id, created_at) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS ocade_device_tasks_user_idx ON public.ocade_device_tasks (user_id);

ALTER TABLE public.ocade_device_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ocade_device_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ocade_device_tasks TO service_role;
