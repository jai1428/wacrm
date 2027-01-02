-- ============================================================
-- 131: AI business advisor (roadmap #75)
--
-- Owners and admins get plain-language advice written from their
-- workspace's own numbers (Reports → Advisor), on demand and, if they
-- switch it on, once a week. Each tip carries the numbers behind it and
-- a link to act on it. They can also ask questions about their numbers.
--
--   * advisor_reports  — each piece of advice that was written
--   * advisor_settings — the weekly schedule, one row per workspace
--   * report_as        — can now also read stage timing and templates
--   * ai_usage_log     — new AI use 'advisor'
--   * notifications    — new type 'advisor'
--   * schedule         — metawox-advisor-cron every 15 minutes
-- ============================================================

-- ------------------------------------------------------------
-- AI log: the advisor is its own kind of AI use
-- ------------------------------------------------------------
ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'suggest', 'brief', 'playground', 'insight', 'follow_up',
                  'help', 'web_chat', 'translate', 'intent', 'knowledge', 'voice', 'setup_check', 'advisor'));

-- ------------------------------------------------------------
-- Notifications
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request',
                  'broadcast_paused', 'ai_limit', 'report_digest', 'lead_assigned', 'ab_test', 'advisor'));

-- ------------------------------------------------------------
-- Advice that was written
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.advisor_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Who asked for it; NULL for the weekly advice.
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  locale TEXT NOT NULL DEFAULT 'en',
  -- Whether AI wrote it, or only the quick checks could be made.
  ai BOOLEAN NOT NULL DEFAULT false,
  -- Why AI didn't write it: no_ai, no_balance, blocked, failed.
  ai_skipped TEXT,
  summary TEXT,
  -- Findings worked out from the numbers (id, kind, severity, values, link).
  signals JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- The tips shown, in order: { signal, title, advice }.
  tips JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- The numbers the advice was written from (questions are answered from these).
  facts JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (period_to >= period_from),
  CHECK (ai_skipped IS NULL OR ai_skipped IN ('no_ai', 'no_balance', 'blocked', 'failed'))
);
CREATE INDEX IF NOT EXISTS advisor_reports_account_idx ON public.advisor_reports (account_id, created_at DESC);

ALTER TABLE public.advisor_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advisor_reports_select ON public.advisor_reports;
CREATE POLICY advisor_reports_select ON public.advisor_reports FOR SELECT USING (is_account_member(account_id, 'admin'));
-- Written only by the server.

-- ------------------------------------------------------------
-- Weekly schedule
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.advisor_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  weekly BOOLEAN NOT NULL DEFAULT false,
  weekday SMALLINT NOT NULL DEFAULT 1 CHECK (weekday BETWEEN 1 AND 7),
  send_hour SMALLINT NOT NULL DEFAULT 9 CHECK (send_hour BETWEEN 0 AND 23),
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  locale TEXT NOT NULL DEFAULT 'en',
  next_run_at TIMESTAMPTZ,
  last_run_at TIMESTAMPTZ,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.advisor_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advisor_settings_select ON public.advisor_settings;
CREATE POLICY advisor_settings_select ON public.advisor_settings FOR SELECT USING (is_account_member(account_id, 'admin'));
-- Written only by the server.

-- Keeps the time zone valid and next_run_at right.
CREATE OR REPLACE FUNCTION public.advisor_settings_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.time_zone := coalesce(report_valid_tz(NEW.time_zone), 'Asia/Kolkata');
  NEW.updated_at := now();
  IF NEW.weekly THEN
    IF TG_OP = 'INSERT' OR NEW.next_run_at IS NULL OR NOT OLD.weekly
       OR NEW.weekday IS DISTINCT FROM OLD.weekday OR NEW.send_hour IS DISTINCT FROM OLD.send_hour
       OR NEW.time_zone IS DISTINCT FROM OLD.time_zone THEN
      NEW.next_run_at := report_digest_next_run('weekly', NEW.send_hour, NEW.weekday, 1, NEW.time_zone, now());
    END IF;
  ELSE
    NEW.next_run_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS advisor_settings_guard ON public.advisor_settings;
CREATE TRIGGER advisor_settings_guard BEFORE INSERT OR UPDATE ON public.advisor_settings
  FOR EACH ROW EXECUTE FUNCTION public.advisor_settings_guard();

-- The scheduler takes due workspaces and moves each to its next week,
-- so two runs never write the same weekly advice twice.
CREATE OR REPLACE FUNCTION public.advisor_claim(p_limit INTEGER DEFAULT 5)
RETURNS TABLE (account_id UUID, due_at TIMESTAMPTZ)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH due AS (
    SELECT s.account_id, s.next_run_at
    FROM advisor_settings s
    WHERE s.weekly AND s.next_run_at IS NOT NULL AND s.next_run_at <= now()
    ORDER BY s.next_run_at
    LIMIT least(greatest(p_limit, 1), 20)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE advisor_settings s
     SET next_run_at = report_digest_next_run('weekly', s.send_hour, s.weekday, 1, s.time_zone, now()),
         last_run_at = now()
    FROM due
   WHERE s.account_id = due.account_id
  RETURNING s.account_id, due.next_run_at
$$;
ALTER FUNCTION public.advisor_claim(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.advisor_claim(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.advisor_claim(INTEGER) TO service_role;

-- ------------------------------------------------------------
-- report_as: stage timing and template results too
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_as(p_user UUID, p_kind TEXT, p_from DATE, p_to DATE, p_tz TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user IS NULL THEN
    RAISE EXCEPTION 'no teammate given' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', p_user::text, TRUE);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, TRUE);
  RETURN CASE p_kind
    WHEN 'business' THEN report_business(p_from, p_to, p_tz)
    WHEN 'team' THEN report_team(p_from, p_to, p_tz)
    WHEN 'health' THEN report_health(p_from, p_to, p_tz)
    WHEN 'stages' THEN report_stages(p_from, p_to, p_tz)
    WHEN 'templates' THEN template_performance(p_from, p_to, p_tz)
    WHEN 'role' THEN jsonb_build_object('admin', (SELECT p.account_id IS NOT NULL AND is_account_member(p.account_id, 'admin')
                                                  FROM profiles p WHERE p.user_id = p_user))
    ELSE NULL
  END;
END;
$$;
ALTER FUNCTION public.report_as(UUID, TEXT, DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_as(UUID, TEXT, DATE, DATE, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_as(UUID, TEXT, DATE, DATE, TEXT) TO service_role;

-- ------------------------------------------------------------
-- Schedule (same token as the other Metawox schedulers, 078)
-- ------------------------------------------------------------
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-advisor-cron';
SELECT cron.schedule(
  'metawox-advisor-cron',
  '*/15 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/advisor/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);

-- Check: expect 2, 2, 1
SELECT
  (SELECT count(*) FROM pg_tables WHERE tablename IN ('advisor_reports', 'advisor_settings')) AS tables,
  (SELECT count(*) FROM pg_proc WHERE proname IN ('advisor_claim', 'advisor_settings_guard')) AS functions,
  (SELECT count(*) FROM cron.job WHERE jobname = 'metawox-advisor-cron') AS schedule;
