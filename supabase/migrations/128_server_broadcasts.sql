-- ============================================================
-- 128: Broadcasts sent by the server, and scheduled broadcasts
--
-- Until now the broadcast wizard sent every message from the browser
-- tab that started it, so a broadcast only went out while that page
-- stayed open, and there was no way to send later.
--
-- send_mode 'server': the wizard saves the broadcast and its
--   recipients (with their values), and Metawox's servers send it.
--   The page can be closed. Broadcasts made before this keep
--   send_mode 'browser' and work as before (Resume still works).
-- status 'scheduled' + scheduled_at: a server broadcast waiting for
--   its time. A runner (every minute) starts scheduled broadcasts when
--   they are due and keeps sending server broadcasts in passes, with
--   the same delivery lock, safety checks and pause as before.
-- header_media_url: the image/video/document for a media-header
--   template, so later passes send the same one.
--
-- Safe to run more than once.
-- ============================================================

ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS send_mode TEXT NOT NULL DEFAULT 'browser';
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS header_media_url TEXT;
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS scheduled_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'broadcasts_send_mode_check') THEN
    ALTER TABLE broadcasts ADD CONSTRAINT broadcasts_send_mode_check CHECK (send_mode IN ('browser', 'server'));
  END IF;
END $$;

-- What the runner looks for.
CREATE INDEX IF NOT EXISTS idx_broadcasts_server_due
  ON broadcasts (status, scheduled_at)
  WHERE send_mode = 'server' AND status IN ('scheduled', 'sending');

-- A scheduled broadcast needs a time, at least a minute from now when
-- it is set, and at most 60 days ahead; only server broadcasts can wait.
CREATE OR REPLACE FUNCTION public.broadcasts_schedule_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'scheduled' THEN
    IF NEW.send_mode <> 'server' THEN
      RAISE EXCEPTION 'Only broadcasts sent by Metawox can be scheduled' USING ERRCODE = '22023';
    END IF;
    IF NEW.scheduled_at IS NULL THEN
      RAISE EXCEPTION 'Pick when to send the broadcast' USING ERRCODE = '22023';
    END IF;
    IF (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'scheduled' OR OLD.scheduled_at IS DISTINCT FROM NEW.scheduled_at) THEN
      IF NEW.scheduled_at < now() + interval '1 minute' THEN
        RAISE EXCEPTION 'Pick a time at least a minute from now' USING ERRCODE = '22023';
      END IF;
      IF NEW.scheduled_at > now() + interval '60 days' THEN
        RAISE EXCEPTION 'Broadcasts can be scheduled up to 60 days ahead' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_broadcasts_schedule_guard ON broadcasts;
CREATE TRIGGER trg_broadcasts_schedule_guard
  BEFORE INSERT OR UPDATE OF status, scheduled_at, send_mode ON broadcasts
  FOR EACH ROW EXECUTE FUNCTION public.broadcasts_schedule_guard();

-- The runner: every minute (same token as the other Metawox schedulers, 078).
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-broadcast-runner';
SELECT cron.schedule(
  'metawox-broadcast-runner',
  '* * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/broadcasts/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 10000
     ) $$
);

-- Check: expect 3, 1, 1
SELECT
  (SELECT count(*) FROM information_schema.columns
    WHERE table_name = 'broadcasts' AND column_name IN ('send_mode', 'header_media_url', 'scheduled_by')) AS new_columns,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_broadcasts_schedule_guard') AS schedule_guard,
  (SELECT count(*) FROM cron.job WHERE jobname = 'metawox-broadcast-runner') AS runner_job;
