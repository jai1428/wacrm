-- ============================================================
-- 123: Reports — pipeline stage timing and monthly cohorts (roadmap #74)
-- ============================================================
-- * deal_stage_events: every time a deal is created, moves stage or is
--   won / lost / reopened, one row (when, from, to, by whom). Existing
--   deals get one starting row (their current stage, at the time they
--   were created, plus their win or loss), so stage timing fills up from
--   now on.
-- * report_stages(): for owners and admins, per pipeline stage: deals
--   that entered it in the period, deals in it now and their value, the
--   middle (median) days a deal stays, and where deals went next (a later
--   stage, back, won, lost). Plus won / lost and days from new deal to
--   won for each pipeline.
-- * report_cohorts(): for owners and admins, the leads of each month and
--   what they became: replied to, in the pipeline, won within 30, 60 and
--   90 days, revenue, and the middle time to the first reply.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS deal_stage_events (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  deal_id        UUID NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  pipeline_id    UUID,
  from_stage_id  UUID,
  to_stage_id    UUID,
  from_status    TEXT,
  to_status      TEXT NOT NULL,
  actor_user_id  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  -- TRUE for the starting rows written when tracking began.
  backfilled     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_deal_stage_events_deal ON deal_stage_events(deal_id, created_at);
CREATE INDEX IF NOT EXISTS idx_deal_stage_events_account ON deal_stage_events(account_id, created_at);

ALTER TABLE deal_stage_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deal_stage_events_select ON deal_stage_events;
CREATE POLICY deal_stage_events_select ON deal_stage_events FOR SELECT USING (is_account_member(account_id));

CREATE OR REPLACE FUNCTION public.deals_stage_event() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.account_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    INSERT INTO deal_stage_events (account_id, deal_id, pipeline_id, to_stage_id, to_status, actor_user_id, created_at)
    VALUES (NEW.account_id, NEW.id, NEW.pipeline_id, NEW.stage_id, coalesce(NEW.status, 'open'), auth.uid(), coalesce(NEW.created_at, clock_timestamp()));
  ELSIF NEW.stage_id IS DISTINCT FROM OLD.stage_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.pipeline_id IS DISTINCT FROM OLD.pipeline_id THEN
    -- clock_timestamp(): a deal created and moved in one transaction still gets two moments.
    INSERT INTO deal_stage_events (account_id, deal_id, pipeline_id, from_stage_id, to_stage_id, from_status, to_status, actor_user_id, created_at)
    VALUES (NEW.account_id, NEW.id, NEW.pipeline_id, OLD.stage_id, NEW.stage_id, OLD.status, coalesce(NEW.status, 'open'), auth.uid(),
            greatest(clock_timestamp(), coalesce(NEW.created_at, clock_timestamp()) + interval '1 millisecond'));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_deals_stage_event ON deals;
CREATE TRIGGER trg_deals_stage_event
  AFTER INSERT OR UPDATE OF stage_id, status, pipeline_id ON deals
  FOR EACH ROW EXECUTE FUNCTION deals_stage_event();

-- Starting rows for deals that have none yet.
INSERT INTO deal_stage_events (account_id, deal_id, pipeline_id, to_stage_id, to_status, backfilled, created_at)
SELECT d.account_id, d.id, d.pipeline_id, d.stage_id, 'open', TRUE, d.created_at
FROM deals d
WHERE d.account_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM deal_stage_events e WHERE e.deal_id = d.id);
INSERT INTO deal_stage_events (account_id, deal_id, pipeline_id, from_stage_id, to_stage_id, from_status, to_status, backfilled, created_at)
SELECT d.account_id, d.id, d.pipeline_id, d.stage_id, d.stage_id, 'open', d.status, TRUE, coalesce(d.closed_at, d.updated_at, d.created_at)
FROM deals d
WHERE d.account_id IS NOT NULL AND d.status IN ('won', 'lost')
  AND NOT EXISTS (SELECT 1 FROM deal_stage_events e WHERE e.deal_id = d.id AND e.to_status = d.status);

-- ------------------------------------------------------------
-- Stage timing (owners and admins)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_stages(p_from DATE, p_to DATE, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  w RECORD;
  v_currency TEXT;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can see business reports' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);
  SELECT coalesce(a.default_currency, 'INR') INTO v_currency FROM accounts a WHERE a.id = v_account;

  WITH ev AS (
    SELECT e.deal_id, e.to_stage_id AS stage_id, e.to_status AS status, e.created_at AS at,
           lag(e.to_stage_id) OVER w1 AS prev_stage, lag(e.to_status) OVER w1 AS prev_status,
           lead(e.to_stage_id) OVER w1 AS next_stage, lead(e.to_status) OVER w1 AS next_status,
           lead(e.created_at) OVER w1 AS next_at
    FROM deal_stage_events e
    WHERE e.account_id = v_account
    WINDOW w1 AS (PARTITION BY e.deal_id ORDER BY e.created_at, e.id)
  ),
  -- A stay in an open stage: from entering it to the next change of stage or status.
  stays AS (
    SELECT ev.*, st.pipeline_id, st.position
    FROM ev JOIN pipeline_stages st ON st.id = ev.stage_id
    WHERE ev.status = 'open'
      AND (ev.prev_stage IS DISTINCT FROM ev.stage_id OR ev.prev_status IS DISTINCT FROM 'open')
  ),
  -- Where each stay ended: the first later row that is a different stage or not open.
  ended AS (
    SELECT s.deal_id, s.stage_id, s.pipeline_id, s.position, s.at,
           x.at AS left_at, x.stage_id AS to_stage, x.status AS to_status, nx.position AS to_position
    FROM stays s
    LEFT JOIN LATERAL (
      SELECT e2.to_stage_id AS stage_id, e2.to_status AS status, e2.created_at AS at
      FROM deal_stage_events e2
      WHERE e2.deal_id = s.deal_id AND e2.created_at > s.at
        AND (e2.to_stage_id IS DISTINCT FROM s.stage_id OR e2.to_status <> 'open')
      ORDER BY e2.created_at, e2.id
      LIMIT 1
    ) x ON TRUE
    LEFT JOIN pipeline_stages nx ON nx.id = x.stage_id
  ),
  per_stage AS (
    SELECT st.id AS stage_id, st.pipeline_id, st.name, st.position,
      (SELECT count(*) FROM ended e WHERE e.stage_id = st.id AND e.at >= w.start_at AND e.at < w.end_at) AS entered,
      (SELECT count(*) FROM deals d WHERE d.account_id = v_account AND d.stage_id = st.id AND d.status = 'open') AS open_now,
      (SELECT coalesce(sum(d.value) FILTER (WHERE coalesce(d.currency, v_currency) = v_currency), 0)
         FROM deals d WHERE d.account_id = v_account AND d.stage_id = st.id AND d.status = 'open') AS open_value,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM e.left_at - e.at) / 86400.0)
         FROM ended e WHERE e.stage_id = st.id AND e.left_at >= w.start_at AND e.left_at < w.end_at) AS median_days,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM now() - e.at) / 86400.0)
         FROM ended e JOIN deals d ON d.id = e.deal_id
         WHERE e.stage_id = st.id AND e.left_at IS NULL AND d.status = 'open') AS waiting_days,
      (SELECT count(*) FROM ended e WHERE e.stage_id = st.id AND e.left_at >= w.start_at AND e.left_at < w.end_at
         AND e.to_status = 'open' AND e.to_position > e.position) AS moved_on,
      (SELECT count(*) FROM ended e WHERE e.stage_id = st.id AND e.left_at >= w.start_at AND e.left_at < w.end_at
         AND e.to_status = 'open' AND (e.to_position IS NULL OR e.to_position <= e.position)) AS moved_back,
      (SELECT count(*) FROM ended e WHERE e.stage_id = st.id AND e.left_at >= w.start_at AND e.left_at < w.end_at
         AND e.to_status = 'won') AS won,
      (SELECT count(*) FROM ended e WHERE e.stage_id = st.id AND e.left_at >= w.start_at AND e.left_at < w.end_at
         AND e.to_status = 'lost') AS lost
    FROM pipeline_stages st
    JOIN pipelines pl ON pl.id = st.pipeline_id
    WHERE pl.account_id = v_account
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'currency', v_currency,
    'trackedMoves', (SELECT count(*) FROM deal_stage_events e WHERE e.account_id = v_account AND NOT e.backfilled AND e.from_status IS NOT NULL),
    'backfilledDeals', (SELECT count(DISTINCT e.deal_id) FROM deal_stage_events e WHERE e.account_id = v_account AND e.backfilled),
    'pipelines', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pl.id,
        'name', pl.name,
        'newDeals', (SELECT count(*) FROM deals d WHERE d.pipeline_id = pl.id AND d.created_at >= w.start_at AND d.created_at < w.end_at),
        'won', (SELECT count(*) FROM deals d WHERE d.pipeline_id = pl.id AND d.status = 'won' AND d.closed_at >= w.start_at AND d.closed_at < w.end_at),
        'lost', (SELECT count(*) FROM deals d WHERE d.pipeline_id = pl.id AND d.status = 'lost' AND d.closed_at >= w.start_at AND d.closed_at < w.end_at),
        'daysToWin', (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY greatest(extract(epoch FROM d.closed_at - d.created_at), 0) / 86400.0)::numeric, 1)
                        FROM deals d WHERE d.pipeline_id = pl.id AND d.status = 'won' AND d.closed_at >= w.start_at AND d.closed_at < w.end_at),
        'stages', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', ps.stage_id, 'name', ps.name, 'entered', ps.entered, 'openNow', ps.open_now, 'openValue', ps.open_value,
            'medianDays', round(ps.median_days::numeric, 1), 'waitingDays', round(ps.waiting_days::numeric, 1),
            'movedOn', ps.moved_on, 'movedBack', ps.moved_back, 'won', ps.won, 'lost', ps.lost
          ) ORDER BY ps.position)
          FROM per_stage ps WHERE ps.pipeline_id = pl.id
        ), '[]'::jsonb)
      ) ORDER BY pl.name)
      FROM pipelines pl WHERE pl.account_id = v_account
    ), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_stages(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_stages(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_stages(DATE, DATE, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- Monthly cohorts (owners and admins)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_cohorts(p_months INTEGER DEFAULT 6, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_tz TEXT := 'UTC';
  v_months INTEGER := least(greatest(coalesce(p_months, 6), 1), 24);
  v_first DATE;
  v_currency TEXT;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can see business reports' USING ERRCODE = '42501';
  END IF;
  IF p_tz IS NOT NULL THEN
    BEGIN
      PERFORM now() AT TIME ZONE p_tz;
      v_tz := p_tz;
    EXCEPTION WHEN invalid_parameter_value THEN
      v_tz := 'UTC';
    END;
  END IF;
  v_first := (date_trunc('month', now() AT TIME ZONE v_tz) - make_interval(months => v_months - 1))::date;
  SELECT coalesce(a.default_currency, 'INR') INTO v_currency FROM accounts a WHERE a.id = v_account;

  WITH leads AS (
    SELECT c.id, date_trunc('month', c.created_at AT TIME ZONE v_tz)::date AS month, c.created_at, c.first_touched_at
    FROM contacts c
    WHERE c.account_id = v_account AND c.created_at >= (v_first::timestamp AT TIME ZONE v_tz)
  ),
  firstwin AS (
    SELECT d.contact_id, min(d.closed_at) AS won_at,
           sum(d.value) FILTER (WHERE coalesce(d.currency, v_currency) = v_currency) AS revenue
    FROM deals d
    WHERE d.account_id = v_account AND d.status = 'won' AND d.contact_id IN (SELECT id FROM leads)
    GROUP BY d.contact_id
  ),
  months AS (
    SELECT generate_series(v_first, date_trunc('month', now() AT TIME ZONE v_tz)::date, interval '1 month')::date AS month
  )
  SELECT jsonb_build_object(
    'currency', v_currency,
    'months', coalesce(jsonb_agg(jsonb_build_object(
      'month', m.month,
      'ageDays', (now() AT TIME ZONE v_tz)::date - m.month,
      'leads', (SELECT count(*) FROM leads l WHERE l.month = m.month),
      'replied', (SELECT count(*) FROM leads l WHERE l.month = m.month AND l.first_touched_at IS NOT NULL),
      'repliedSameDay', (SELECT count(*) FROM leads l WHERE l.month = m.month AND l.first_touched_at < l.created_at + interval '1 day'),
      'inPipeline', (SELECT count(*) FROM leads l WHERE l.month = m.month AND EXISTS (SELECT 1 FROM deals d WHERE d.contact_id = l.id)),
      'won', (SELECT count(*) FROM leads l JOIN firstwin f ON f.contact_id = l.id WHERE l.month = m.month),
      'won30', (SELECT count(*) FROM leads l JOIN firstwin f ON f.contact_id = l.id WHERE l.month = m.month AND f.won_at < l.created_at + interval '30 days'),
      'won60', (SELECT count(*) FROM leads l JOIN firstwin f ON f.contact_id = l.id WHERE l.month = m.month AND f.won_at < l.created_at + interval '60 days'),
      'won90', (SELECT count(*) FROM leads l JOIN firstwin f ON f.contact_id = l.id WHERE l.month = m.month AND f.won_at < l.created_at + interval '90 days'),
      'revenue', (SELECT coalesce(sum(f.revenue), 0) FROM leads l JOIN firstwin f ON f.contact_id = l.id WHERE l.month = m.month),
      'medianReplyHours', (SELECT round((percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM l.first_touched_at - l.created_at) / 3600.0))::numeric, 1)
                             FROM leads l WHERE l.month = m.month AND l.first_touched_at IS NOT NULL)
    ) ORDER BY m.month DESC), '[]'::jsonb)
  ) INTO v_result
  FROM months m;
  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_cohorts(INTEGER, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_cohorts(INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_cohorts(INTEGER, TEXT) TO authenticated;

-- Check: expect 1, 1, 1, and the number of deals (each has a starting row)
SELECT
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_stages') AS report_stages,
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_cohorts') AS report_cohorts,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_deals_stage_event') AS stage_trigger,
  (SELECT count(DISTINCT deal_id) FROM deal_stage_events) AS deals_tracked;
