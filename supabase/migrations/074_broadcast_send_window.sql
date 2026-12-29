-- Per-broadcast IST send window + paused status for overnight resume.

ALTER TABLE public.broadcasts
  ADD COLUMN IF NOT EXISTS send_window_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS send_window_start time,
  ADD COLUMN IF NOT EXISTS send_window_end time,
  ADD COLUMN IF NOT EXISTS send_window_timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN IF NOT EXISTS send_run_started_at timestamptz;

ALTER TABLE public.broadcasts DROP CONSTRAINT IF EXISTS broadcasts_status_check;
ALTER TABLE public.broadcasts ADD CONSTRAINT broadcasts_status_check
  CHECK (status IN (
    'draft',
    'scheduled',
    'sending',
    'paused',
    'sent',
    'failed',
    'stopped'
  ));

ALTER TABLE public.broadcasts DROP CONSTRAINT IF EXISTS broadcasts_send_window_times_check;
ALTER TABLE public.broadcasts ADD CONSTRAINT broadcasts_send_window_times_check
  CHECK (
    send_window_enabled = false
    OR (
      send_window_start IS NOT NULL
      AND send_window_end IS NOT NULL
      AND send_window_start < send_window_end
    )
  );

CREATE INDEX IF NOT EXISTS idx_broadcasts_paused_window
  ON public.broadcasts (status, send_window_enabled)
  WHERE status = 'paused' AND send_window_enabled = true;

CREATE INDEX IF NOT EXISTS idx_broadcasts_sending_run
  ON public.broadcasts (status, send_run_started_at)
  WHERE status = 'sending';
