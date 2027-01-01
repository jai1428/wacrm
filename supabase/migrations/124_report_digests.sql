-- ============================================================
-- 124: Reports part 2 (roadmap #74)
--
--  * report_settings: the workspace's report time zone (used for the
--    daily summary and as the default for digests).
--  * report_daily: one row per workspace per day with the numbers the
--    trend chart needs, refreshed by the scheduler every hour (the last
--    3 days) and every night (the last 35 days). report_trend now reads
--    finished days from it instead of scanning every message, and
--    counts only today and yesterday live.
--  * saved_reports: a tab with its period and compare settings saved
--    under a name, for yourself or (owners and admins) the workspace.
--  * report_digests (+ report_digest_runs): daily, weekly or monthly
--    report digests sent as a notification, by email and on WhatsApp.
--    Sent by /api/reports/digests/cron, called every 10 minutes.
--  * report_as(): lets that scheduler read a report exactly as the
--    recipient would see it (owners/admins: the business; agents: their
--    own numbers). Server only.
--
-- Safe to run more than once.
-- ============================================================

-- ------------------------------------------------------------
-- Time zones: old names browsers still report, mapped to the current one
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_tz_canonical(p_tz TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE p_tz
    WHEN 'Asia/Calcutta' THEN 'Asia/Kolkata'
    WHEN 'Asia/Katmandu' THEN 'Asia/Kathmandu'
    WHEN 'Asia/Rangoon' THEN 'Asia/Yangon'
    WHEN 'Asia/Saigon' THEN 'Asia/Ho_Chi_Minh'
    WHEN 'Asia/Dacca' THEN 'Asia/Dhaka'
    WHEN 'Asia/Thimbu' THEN 'Asia/Thimphu'
    WHEN 'Asia/Ujung_Pandang' THEN 'Asia/Makassar'
    WHEN 'Europe/Kiev' THEN 'Europe/Kyiv'
    WHEN 'America/Buenos_Aires' THEN 'America/Argentina/Buenos_Aires'
    WHEN 'Pacific/Truk' THEN 'Pacific/Chuuk'
    WHEN 'Atlantic/Faeroe' THEN 'Atlantic/Faroe'
    ELSE p_tz
  END
$$;

-- A valid time zone name, or NULL.
CREATE OR REPLACE FUNCTION public.report_valid_tz(p_tz TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  IF p_tz IS NULL OR char_length(p_tz) > 64 THEN RETURN NULL; END IF;
  PERFORM now() AT TIME ZONE p_tz;
  RETURN report_tz_canonical(p_tz);
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN NULL;
END;
$$;

-- ------------------------------------------------------------
-- Workspace report settings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.report_settings (
  account_id  UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  time_zone   TEXT NOT NULL DEFAULT 'Asia/Kolkata' CHECK (char_length(time_zone) BETWEEN 1 AND 64),
  updated_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.report_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS report_settings_select ON public.report_settings;
CREATE POLICY report_settings_select ON public.report_settings FOR SELECT USING (is_account_member(account_id));
-- Written only through set_report_time_zone().

-- Owners and admins set the report time zone. With p_only_if_missing
-- the first visit fills it in from the browser and never overwrites it.
CREATE OR REPLACE FUNCTION public.set_report_time_zone(p_tz TEXT, p_only_if_missing BOOLEAN DEFAULT FALSE)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_tz TEXT := report_valid_tz(p_tz);
  v_old TEXT;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can change report settings' USING ERRCODE = '42501';
  END IF;
  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'unknown time zone' USING ERRCODE = '22023';
  END IF;
  SELECT time_zone INTO v_old FROM report_settings WHERE account_id = v_account;
  IF v_old IS NOT NULL AND (p_only_if_missing OR v_old = v_tz) THEN
    RETURN v_old;
  END IF;
  INSERT INTO report_settings (account_id, time_zone, updated_by)
  VALUES (v_account, v_tz, auth.uid())
  ON CONFLICT (account_id) DO UPDATE SET time_zone = EXCLUDED.time_zone, updated_by = EXCLUDED.updated_by, updated_at = now();
  IF v_old IS NOT NULL THEN
    INSERT INTO activity_log (account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
    VALUES (v_account, auth.uid(), 'updated', 'report_settings', NULL, 'Report time zone',
            jsonb_build_object('changes', jsonb_build_object('time_zone', jsonb_build_object('from', v_old, 'to', v_tz))));
  END IF;
  RETURN v_tz;
END;
$$;
ALTER FUNCTION public.set_report_time_zone(TEXT, BOOLEAN) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_report_time_zone(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_report_time_zone(TEXT, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- Daily numbers, counted live (used by the refresh and for recent days)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_daily_live(
  p_account UUID, p_from DATE, p_to DATE, p_tz TEXT, p_currency TEXT
) RETURNS TABLE (
  day DATE, leads BIGINT, replied BIGINT, deals_won BIGINT, revenue NUMERIC,
  ad_spend NUMERIC, replies BIGINT, ai_replies BIGINT, incoming BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH bounds AS (
    SELECT p_from::timestamp AT TIME ZONE p_tz AS start_at, (p_to + 1)::timestamp AT TIME ZONE p_tz AS end_at
  ),
  days AS (
    SELECT d::date AS day FROM generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  ),
  l AS (
    SELECT (c.created_at AT TIME ZONE p_tz)::date AS day, count(*) AS leads,
           count(*) FILTER (WHERE c.first_touched_at IS NOT NULL) AS replied
    FROM contacts c, bounds b
    WHERE c.account_id = p_account AND c.created_at >= b.start_at AND c.created_at < b.end_at
    GROUP BY 1
  ),
  wn AS (
    SELECT (d.closed_at AT TIME ZONE p_tz)::date AS day, count(*) AS deals_won,
           coalesce(sum(d.value) FILTER (WHERE coalesce(d.currency, p_currency) = p_currency), 0) AS revenue
    FROM deals d, bounds b
    WHERE d.account_id = p_account AND d.status = 'won' AND d.closed_at >= b.start_at AND d.closed_at < b.end_at
    GROUP BY 1
  ),
  sp AS (
    SELECT s.day, sum(s.spend) AS ad_spend
    FROM ad_spend_daily s
    WHERE s.account_id = p_account AND s.day >= p_from AND s.day <= p_to
    GROUP BY 1
  ),
  se AS (
    SELECT (m.created_at AT TIME ZONE p_tz)::date AS day,
           count(*) FILTER (WHERE m.sender_type = 'agent') AS replies,
           count(*) FILTER (WHERE m.ai_generated) AS ai_replies,
           count(*) FILTER (WHERE m.sender_type = 'customer') AS incoming
    FROM messages m
    JOIN conversations cv ON cv.id = m.conversation_id, bounds b
    WHERE cv.account_id = p_account AND m.created_at >= b.start_at AND m.created_at < b.end_at
      AND m.status <> 'failed'
    GROUP BY 1
  )
  SELECT dd.day,
         coalesce(l.leads, 0), coalesce(l.replied, 0), coalesce(wn.deals_won, 0), coalesce(wn.revenue, 0),
         coalesce(sp.ad_spend, 0), coalesce(se.replies, 0), coalesce(se.ai_replies, 0), coalesce(se.incoming, 0)
  FROM days dd
  LEFT JOIN l ON l.day = dd.day
  LEFT JOIN wn ON wn.day = dd.day
  LEFT JOIN sp ON sp.day = dd.day
  LEFT JOIN se ON se.day = dd.day
$$;
ALTER FUNCTION public.report_daily_live(UUID, DATE, DATE, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_daily_live(UUID, DATE, DATE, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- The daily summary table
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.report_daily (
  account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day           DATE NOT NULL,
  time_zone     TEXT NOT NULL,
  currency      TEXT NOT NULL,
  leads         INTEGER NOT NULL DEFAULT 0,
  replied       INTEGER NOT NULL DEFAULT 0,
  deals_won     INTEGER NOT NULL DEFAULT 0,
  revenue       NUMERIC NOT NULL DEFAULT 0,
  ad_spend      NUMERIC NOT NULL DEFAULT 0,
  replies       INTEGER NOT NULL DEFAULT 0,
  ai_replies    INTEGER NOT NULL DEFAULT 0,
  incoming      INTEGER NOT NULL DEFAULT 0,
  refreshed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, day)
);
ALTER TABLE public.report_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS report_daily_select ON public.report_daily;
CREATE POLICY report_daily_select ON public.report_daily FOR SELECT USING (is_account_member(account_id, 'admin'));
-- Written only by the refresh below.

-- Rebuilds one workspace's days [p_from, p_to]. If the report time zone
-- or currency changed, the old rows no longer add up, so everything is
-- rebuilt (up to 400 days back).
CREATE OR REPLACE FUNCTION public.refresh_report_daily_account(p_account UUID, p_from DATE, p_to DATE)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz TEXT;
  v_currency TEXT;
  v_today DATE;
  v_from DATE := p_from;
  v_to DATE := p_to;
  v_count INTEGER;
BEGIN
  SELECT coalesce(report_valid_tz(s.time_zone), 'Asia/Kolkata') INTO v_tz FROM report_settings s WHERE s.account_id = p_account;
  v_tz := coalesce(v_tz, 'Asia/Kolkata');
  SELECT coalesce(a.default_currency, 'INR') INTO v_currency FROM accounts a WHERE a.id = p_account;
  IF v_currency IS NULL THEN RETURN 0; END IF;
  v_today := (now() AT TIME ZONE v_tz)::date;

  IF EXISTS (SELECT 1 FROM report_daily r WHERE r.account_id = p_account AND (r.time_zone <> v_tz OR r.currency <> v_currency))
     OR NOT EXISTS (SELECT 1 FROM report_daily r WHERE r.account_id = p_account) THEN
    DELETE FROM report_daily WHERE account_id = p_account;
    v_from := v_today - 400;
    v_to := v_today - 1;
  END IF;
  v_to := least(v_to, v_today - 1);
  IF v_from > v_to THEN RETURN 0; END IF;

  INSERT INTO report_daily (account_id, day, time_zone, currency, leads, replied, deals_won, revenue,
                            ad_spend, replies, ai_replies, incoming, refreshed_at)
  SELECT p_account, x.day, v_tz, v_currency, x.leads, x.replied, x.deals_won, x.revenue,
         x.ad_spend, x.replies, x.ai_replies, x.incoming, now()
  FROM report_daily_live(p_account, v_from, v_to, v_tz, v_currency) x
  ON CONFLICT (account_id, day) DO UPDATE SET
    time_zone = EXCLUDED.time_zone, currency = EXCLUDED.currency,
    leads = EXCLUDED.leads, replied = EXCLUDED.replied, deals_won = EXCLUDED.deals_won,
    revenue = EXCLUDED.revenue, ad_spend = EXCLUDED.ad_spend, replies = EXCLUDED.replies,
    ai_replies = EXCLUDED.ai_replies, incoming = EXCLUDED.incoming, refreshed_at = now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  DELETE FROM report_daily WHERE account_id = p_account AND day < v_today - 400;
  RETURN v_count;
END;
$$;
ALTER FUNCTION public.refresh_report_daily_account(UUID, DATE, DATE) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.refresh_report_daily_account(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;

-- Every workspace: its last p_days finished days (in its own time zone).
-- One slow workspace can't stop the rest; errors are skipped.
CREATE OR REPLACE FUNCTION public.refresh_report_daily(p_days INTEGER DEFAULT 3)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a RECORD;
  v_tz TEXT;
  v_today DATE;
  v_done INTEGER := 0;
BEGIN
  FOR a IN SELECT id FROM accounts ORDER BY id LOOP
    BEGIN
      SELECT coalesce(report_valid_tz(s.time_zone), 'Asia/Kolkata') INTO v_tz FROM report_settings s WHERE s.account_id = a.id;
      v_tz := coalesce(v_tz, 'Asia/Kolkata');
      v_today := (now() AT TIME ZONE v_tz)::date;
      PERFORM refresh_report_daily_account(a.id, v_today - greatest(least(p_days, 400), 1), v_today - 1);
      v_done := v_done + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'report_daily refresh failed for %: %', a.id, SQLERRM;
    END;
  END LOOP;
  -- Digest history older than 90 days isn't needed.
  DELETE FROM report_digest_runs WHERE created_at < now() - interval '90 days';
  RETURN v_done;
END;
$$;

-- ------------------------------------------------------------
-- Trend: finished days from the summary, today and yesterday live
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_trend(p_from DATE, p_to DATE, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  w RECORD;
  v_unit TEXT;
  v_currency TEXT;
  v_live_from DATE := p_from;
  v_summary_to DATE;
  v_have INTEGER;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can see business reports' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);
  v_unit := CASE WHEN p_to - p_from + 1 > 62 THEN 'week' ELSE 'day' END;
  SELECT coalesce(a.default_currency, 'INR') INTO v_currency FROM accounts a WHERE a.id = v_account;

  -- Use the summary for finished days when it was built in the same
  -- time zone and currency and covers every day asked for.
  v_summary_to := least(p_to, (now() AT TIME ZONE w.tz)::date - 2);
  IF v_summary_to >= p_from THEN
    SELECT count(*) INTO v_have FROM report_daily r
     WHERE r.account_id = v_account AND r.day BETWEEN p_from AND v_summary_to
       AND r.time_zone = report_tz_canonical(w.tz) AND r.currency = v_currency;
    IF v_have = v_summary_to - p_from + 1 THEN
      v_live_from := v_summary_to + 1;
    END IF;
  END IF;

  WITH daily AS (
    SELECT r.day, r.leads::bigint AS leads, r.replied::bigint AS replied, r.deals_won::bigint AS deals_won,
           r.revenue, r.ad_spend, r.replies::bigint AS replies, r.ai_replies::bigint AS ai_replies, r.incoming::bigint AS incoming
    FROM report_daily r
    WHERE r.account_id = v_account AND r.day >= p_from AND r.day < v_live_from
    UNION ALL
    SELECT x.day, x.leads, x.replied, x.deals_won, x.revenue, x.ad_spend, x.replies, x.ai_replies, x.incoming
    FROM report_daily_live(v_account, v_live_from, p_to, w.tz, v_currency) x
    WHERE v_live_from <= p_to
  ),
  buckets AS (
    SELECT b::date AS b
    FROM generate_series(date_trunc(v_unit, p_from::timestamp), date_trunc(v_unit, p_to::timestamp),
                         CASE WHEN v_unit = 'week' THEN interval '1 week' ELSE interval '1 day' END) b
  ),
  rolled AS (
    SELECT date_trunc(v_unit, d.day::timestamp)::date AS b,
           sum(d.leads) AS leads, sum(d.replied) AS replied, sum(d.deals_won) AS deals_won,
           sum(d.revenue) AS revenue, sum(d.ad_spend) AS ad_spend, sum(d.replies) AS replies,
           sum(d.ai_replies) AS ai_replies, sum(d.incoming) AS incoming
    FROM daily d
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'unit', v_unit,
    'currency', v_currency,
    'points', coalesce(jsonb_agg(jsonb_build_object(
      't', bk.b,
      'leads', coalesce(r.leads, 0),
      'replied', coalesce(r.replied, 0),
      'dealsWon', coalesce(r.deals_won, 0),
      'revenue', coalesce(r.revenue, 0),
      'adSpend', coalesce(r.ad_spend, 0),
      'replies', coalesce(r.replies, 0),
      'aiReplies', coalesce(r.ai_replies, 0),
      'incoming', coalesce(r.incoming, 0)
    ) ORDER BY bk.b), '[]'::jsonb)
  ) INTO v_result
  FROM buckets bk
  LEFT JOIN rolled r ON r.b = bk.b;

  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_trend(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_trend(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_trend(DATE, DATE, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- Saved reports
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.saved_reports (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  params      JSONB NOT NULL DEFAULT '{}'::jsonb
              CHECK (jsonb_typeof(params) = 'object' AND pg_column_size(params) <= 2000),
  shared      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_saved_reports_account ON public.saved_reports(account_id, user_id);
ALTER TABLE public.saved_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS saved_reports_select ON public.saved_reports;
DROP POLICY IF EXISTS saved_reports_insert ON public.saved_reports;
DROP POLICY IF EXISTS saved_reports_update ON public.saved_reports;
DROP POLICY IF EXISTS saved_reports_delete ON public.saved_reports;
CREATE POLICY saved_reports_select ON public.saved_reports FOR SELECT
  USING (is_account_member(account_id) AND (user_id = auth.uid() OR shared));
-- Only owners and admins share a view with the whole workspace.
CREATE POLICY saved_reports_insert ON public.saved_reports FOR INSERT
  WITH CHECK (user_id = auth.uid() AND is_account_member(account_id)
              AND (NOT shared OR is_account_member(account_id, 'admin')));
CREATE POLICY saved_reports_update ON public.saved_reports FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND is_account_member(account_id)
              AND (NOT shared OR is_account_member(account_id, 'admin')));
CREATE POLICY saved_reports_delete ON public.saved_reports FOR DELETE
  USING (user_id = auth.uid() OR (shared AND is_account_member(account_id, 'admin')));

-- At most 50 saved reports each.
CREATE OR REPLACE FUNCTION public.saved_reports_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT count(*) FROM saved_reports WHERE user_id = NEW.user_id AND account_id = NEW.account_id) >= 50 THEN
    RAISE EXCEPTION 'you can save up to 50 reports' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_saved_reports_limit ON public.saved_reports;
CREATE TRIGGER trg_saved_reports_limit BEFORE INSERT ON public.saved_reports
  FOR EACH ROW EXECUTE FUNCTION public.saved_reports_limit();

-- ------------------------------------------------------------
-- Digests
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_valid_phones(p_numbers TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(bool_and(n ~ '^\+?[1-9][0-9]{7,14}$'), TRUE) FROM unnest(p_numbers) n
$$;

CREATE TABLE IF NOT EXISTS public.report_digests (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id            UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by            UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name                  TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  frequency             TEXT NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily', 'weekly', 'monthly')),
  send_hour             SMALLINT NOT NULL DEFAULT 9 CHECK (send_hour BETWEEN 0 AND 23),
  weekday               SMALLINT NOT NULL DEFAULT 1 CHECK (weekday BETWEEN 1 AND 7),  -- 1 = Monday
  month_day             SMALLINT NOT NULL DEFAULT 1 CHECK (month_day BETWEEN 1 AND 28),
  time_zone             TEXT NOT NULL DEFAULT 'Asia/Kolkata' CHECK (char_length(time_zone) BETWEEN 1 AND 64),
  recipients            UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(recipients) <= 50),
  notify                BOOLEAN NOT NULL DEFAULT TRUE,
  email                 BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp              BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_numbers      TEXT[] NOT NULL DEFAULT '{}'
                        CHECK (cardinality(whatsapp_numbers) <= 10 AND report_valid_phones(whatsapp_numbers)),
  whatsapp_template_id  UUID REFERENCES message_templates(id) ON DELETE SET NULL,
  active                BOOLEAN NOT NULL DEFAULT TRUE,
  next_run_at           TIMESTAMPTZ,
  last_run_at           TIMESTAMPTZ,
  last_status           TEXT CHECK (last_status IS NULL OR char_length(last_status) <= 300),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_report_digests_due ON public.report_digests(next_run_at) WHERE active;
CREATE INDEX IF NOT EXISTS idx_report_digests_account ON public.report_digests(account_id);
ALTER TABLE public.report_digests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS report_digests_select ON public.report_digests;
DROP POLICY IF EXISTS report_digests_insert ON public.report_digests;
DROP POLICY IF EXISTS report_digests_update ON public.report_digests;
DROP POLICY IF EXISTS report_digests_delete ON public.report_digests;
CREATE POLICY report_digests_select ON public.report_digests FOR SELECT USING (is_account_member(account_id, 'admin'));
CREATE POLICY report_digests_insert ON public.report_digests FOR INSERT
  WITH CHECK (is_account_member(account_id, 'admin') AND created_by = auth.uid());
CREATE POLICY report_digests_update ON public.report_digests FOR UPDATE
  USING (is_account_member(account_id, 'admin')) WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY report_digests_delete ON public.report_digests FOR DELETE USING (is_account_member(account_id, 'admin'));

-- The next send time after p_after, at send_hour:00 local time.
CREATE OR REPLACE FUNCTION public.report_digest_next_run(
  p_frequency TEXT, p_hour INTEGER, p_weekday INTEGER, p_month_day INTEGER, p_tz TEXT, p_after TIMESTAMPTZ
) RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_tz TEXT := coalesce(report_valid_tz(p_tz), 'Asia/Kolkata');
  v_day DATE := (p_after AT TIME ZONE v_tz)::date;
  d DATE;
  v_at TIMESTAMPTZ;
BEGIN
  FOR i IN 0..62 LOOP
    d := v_day + i;
    IF p_frequency = 'daily'
       OR (p_frequency = 'weekly' AND extract(isodow FROM d) = p_weekday)
       OR (p_frequency = 'monthly' AND extract(day FROM d) = p_month_day) THEN
      v_at := (d + make_time(p_hour, 0, 0)) AT TIME ZONE v_tz;
      IF v_at > p_after THEN RETURN v_at; END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Checks a digest before it's saved, and keeps next_run_at right.
CREATE OR REPLACE FUNCTION public.report_digests_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  NEW.time_zone := report_valid_tz(NEW.time_zone);
  IF NEW.time_zone IS NULL THEN
    RAISE EXCEPTION 'unknown time zone' USING ERRCODE = '22023';
  END IF;
  -- Recipients must be teammates in this workspace.
  NEW.recipients := ARRAY(SELECT DISTINCT r FROM unnest(NEW.recipients) r);
  IF EXISTS (SELECT 1 FROM unnest(NEW.recipients) r
             WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = r AND p.account_id = NEW.account_id)) THEN
    RAISE EXCEPTION 'recipients must be members of this workspace' USING ERRCODE = '23514';
  END IF;
  NEW.whatsapp_numbers := ARRAY(SELECT DISTINCT regexp_replace(n, '[^0-9+]', '', 'g') FROM unnest(NEW.whatsapp_numbers) n
                                WHERE btrim(n) <> '');
  IF NEW.whatsapp_template_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM message_templates t WHERE t.id = NEW.whatsapp_template_id AND t.account_id = NEW.account_id) THEN
    RAISE EXCEPTION 'template must belong to this workspace' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND (SELECT count(*) FROM report_digests WHERE account_id = NEW.account_id) >= 20 THEN
    RAISE EXCEPTION 'a workspace can have up to 20 digests' USING ERRCODE = '23514';
  END IF;

  IF NOT NEW.active THEN
    NEW.next_run_at := NULL;
  ELSIF TG_OP = 'INSERT' OR NOT OLD.active OR NEW.next_run_at IS NULL
        OR (NEW.frequency, NEW.send_hour, NEW.weekday, NEW.month_day, NEW.time_zone)
           IS DISTINCT FROM (OLD.frequency, OLD.send_hour, OLD.weekday, OLD.month_day, OLD.time_zone) THEN
    NEW.next_run_at := report_digest_next_run(NEW.frequency, NEW.send_hour, NEW.weekday, NEW.month_day, NEW.time_zone, now());
  END IF;
  IF TG_OP = 'UPDATE' THEN NEW.updated_at := now(); END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_report_digests_guard ON public.report_digests;
CREATE TRIGGER trg_report_digests_guard BEFORE INSERT OR UPDATE ON public.report_digests
  FOR EACH ROW EXECUTE FUNCTION public.report_digests_guard();

-- Activity log for digest changes made by people (not the scheduler).
CREATE OR REPLACE FUNCTION public.report_digests_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row report_digests := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  v_changes JSONB := '{}'::jsonb;
  v_col TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' THEN
    FOREACH v_col IN ARRAY ARRAY['name', 'frequency', 'send_hour', 'weekday', 'month_day', 'time_zone',
                                 'notify', 'email', 'whatsapp', 'active'] LOOP
      IF to_jsonb(OLD) -> v_col IS DISTINCT FROM to_jsonb(NEW) -> v_col THEN
        v_changes := v_changes || jsonb_build_object(v_col, jsonb_build_object('from', to_jsonb(OLD) -> v_col, 'to', to_jsonb(NEW) -> v_col));
      END IF;
    END LOOP;
    IF OLD.recipients IS DISTINCT FROM NEW.recipients THEN
      v_changes := v_changes || jsonb_build_object('recipients', jsonb_build_object('from', cardinality(OLD.recipients), 'to', cardinality(NEW.recipients)));
    END IF;
    IF OLD.whatsapp_numbers IS DISTINCT FROM NEW.whatsapp_numbers THEN
      v_changes := v_changes || jsonb_build_object('whatsapp_numbers', jsonb_build_object('from', cardinality(OLD.whatsapp_numbers), 'to', cardinality(NEW.whatsapp_numbers)));
    END IF;
    IF v_changes = '{}'::jsonb THEN RETURN NULL; END IF;
  END IF;
  INSERT INTO activity_log (account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
  VALUES (v_row.account_id, auth.uid(),
          CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'DELETE' THEN 'deleted' ELSE 'updated' END,
          'report_digest', v_row.id, left(v_row.name, 120),
          CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object('changes', v_changes) ELSE '{}'::jsonb END);
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS trg_report_digests_audit ON public.report_digests;
CREATE TRIGGER trg_report_digests_audit AFTER INSERT OR UPDATE OR DELETE ON public.report_digests
  FOR EACH ROW EXECUTE FUNCTION public.report_digests_audit();

-- What each send did, per recipient and channel.
CREATE TABLE IF NOT EXISTS public.report_digest_runs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  digest_id    UUID NOT NULL REFERENCES report_digests(id) ON DELETE CASCADE,
  account_id   UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  period_from  DATE NOT NULL,
  period_to    DATE NOT NULL,
  channel      TEXT NOT NULL CHECK (channel IN ('notify', 'email', 'whatsapp')),
  target       TEXT NOT NULL CHECK (char_length(target) <= 120),
  status       TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  detail       TEXT CHECK (detail IS NULL OR char_length(detail) <= 300),
  manual       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_report_digest_runs_digest ON public.report_digest_runs(digest_id, created_at DESC);
ALTER TABLE public.report_digest_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS report_digest_runs_select ON public.report_digest_runs;
CREATE POLICY report_digest_runs_select ON public.report_digest_runs FOR SELECT USING (is_account_member(account_id, 'admin'));
-- Written only by the server.

-- The scheduler takes due digests and moves each to its next time, so
-- two runs never send the same digest twice.
CREATE OR REPLACE FUNCTION public.report_digests_claim(p_limit INTEGER DEFAULT 20)
RETURNS TABLE (id UUID, due_at TIMESTAMPTZ)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH due AS (
    SELECT d.id, d.next_run_at
    FROM report_digests d
    WHERE d.active AND d.next_run_at IS NOT NULL AND d.next_run_at <= now()
    ORDER BY d.next_run_at
    LIMIT least(greatest(p_limit, 1), 50)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE report_digests d
     SET next_run_at = report_digest_next_run(d.frequency, d.send_hour, d.weekday, d.month_day, d.time_zone, now()),
         last_run_at = now()
    FROM due
   WHERE d.id = due.id
  RETURNING d.id, due.next_run_at
$$;
ALTER FUNCTION public.report_digests_claim(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_digests_claim(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_digests_claim(INTEGER) TO service_role;

-- Reads a report as one teammate would see it. Server only: used to
-- build each recipient's digest with exactly their own permissions.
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
-- Notifications for digests
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request',
                  'broadcast_paused', 'ai_limit', 'report_digest'));

-- ------------------------------------------------------------
-- Schedules (same token as the other Metawox schedulers, 078)
-- ------------------------------------------------------------
SELECT cron.unschedule(jobname) FROM cron.job
 WHERE jobname IN ('metawox-report-digests-cron', 'metawox-report-daily-hourly', 'metawox-report-daily-nightly');
SELECT cron.schedule(
  'metawox-report-digests-cron',
  '*/10 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/reports/digests/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
SELECT cron.schedule('metawox-report-daily-hourly', '7 * * * *', $$ SELECT public.refresh_report_daily(3) $$);
SELECT cron.schedule('metawox-report-daily-nightly', '23 21 * * *', $$ SELECT public.refresh_report_daily(35) $$);

ALTER FUNCTION public.refresh_report_daily(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.refresh_report_daily(INTEGER) FROM PUBLIC, anon, authenticated;

-- Build the summary now (every workspace, up to 400 days back).
SELECT public.refresh_report_daily(400);

-- Check: expect 1, 1, 1, 1, 3, and the number of workspaces with a summary
SELECT
  (SELECT count(*) FROM pg_tables WHERE tablename = 'saved_reports') AS saved_reports,
  (SELECT count(*) FROM pg_tables WHERE tablename = 'report_digests') AS report_digests,
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_as') AS report_as,
  (SELECT count(*) FROM pg_proc WHERE proname = 'refresh_report_daily') AS refresh,
  (SELECT count(*) FROM cron.job WHERE jobname LIKE 'metawox-report-%') AS schedules,
  (SELECT count(DISTINCT account_id) FROM report_daily) AS workspaces_summarised;
