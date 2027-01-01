-- ============================================================
-- 121: Reports — trends, drill-down and targets (roadmap #73)
-- ============================================================
-- * report_trend(): leads, replies, deals won, revenue and ad spend per
--   day (per week for periods longer than two months), for the charts.
-- * report_drill(): the exact contacts or deals behind a number on the
--   Reports page (up to 500, with the total). Owners and admins can open
--   any list; agents and viewers only their own untouched leads and
--   overdue follow-ups.
-- * report_targets + set_report_target(): monthly targets for the
--   workspace (new leads, deals won, revenue) and for each teammate
--   (deals won, revenue). Only owners and admins set them; everyone sees
--   the workspace's and their own.
-- Safe to run more than once.

-- ------------------------------------------------------------
-- Which ad campaign first brought each contact (lead form, or a
-- click-to-WhatsApp ad matched to its campaign). Same rule as
-- report_business().
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_contact_campaigns(p_account UUID)
RETURNS TABLE (contact_id UUID, ckey TEXT, campaign_name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ad_map AS (
    SELECT DISTINCT ON (s.ad_id) s.ad_id, s.campaign_id, s.campaign_name
    FROM ad_spend_daily s
    WHERE s.account_id = p_account AND s.ad_id IS NOT NULL
    ORDER BY s.ad_id, s.day DESC
  ),
  touch AS (
    SELECT l.contact_id, l.campaign_id, l.campaign_name, l.created_at AS at
    FROM lead_ad_leads l
    WHERE l.account_id = p_account AND l.contact_id IS NOT NULL
    UNION ALL
    SELECT ac.contact_id, m.campaign_id,
           coalesce(m.campaign_name, nullif(ac.headline, '')), coalesce(ac.clicked_at, ac.created_at)
    FROM ad_clicks ac
    LEFT JOIN ad_map m ON m.ad_id = ac.source_id
    WHERE ac.account_id = p_account AND ac.contact_id IS NOT NULL
  )
  SELECT DISTINCT ON (t.contact_id) t.contact_id,
         coalesce(t.campaign_id, 'name:' || coalesce(t.campaign_name, '')),
         t.campaign_name
  FROM touch t
  ORDER BY t.contact_id, t.at;
$$;
ALTER FUNCTION public.report_contact_campaigns(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_contact_campaigns(UUID) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Trend (owners and admins)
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
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can see business reports' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);
  v_unit := CASE WHEN p_to - p_from + 1 > 62 THEN 'week' ELSE 'day' END;
  SELECT coalesce(a.default_currency, 'INR') INTO v_currency FROM accounts a WHERE a.id = v_account;

  WITH buckets AS (
    SELECT b::date AS b
    FROM generate_series(date_trunc(v_unit, p_from::timestamp), date_trunc(v_unit, p_to::timestamp),
                         CASE WHEN v_unit = 'week' THEN interval '1 week' ELSE interval '1 day' END) b
  ),
  leads AS (
    SELECT date_trunc(v_unit, c.created_at AT TIME ZONE w.tz)::date AS b,
           count(*) AS leads,
           count(*) FILTER (WHERE c.first_touched_at IS NOT NULL) AS replied
    FROM contacts c
    WHERE c.account_id = v_account AND c.created_at >= w.start_at AND c.created_at < w.end_at
    GROUP BY 1
  ),
  won AS (
    SELECT date_trunc(v_unit, d.closed_at AT TIME ZONE w.tz)::date AS b,
           count(*) AS deals_won,
           coalesce(sum(d.value) FILTER (WHERE coalesce(d.currency, v_currency) = v_currency), 0) AS revenue
    FROM deals d
    WHERE d.account_id = v_account AND d.status = 'won'
      AND d.closed_at >= w.start_at AND d.closed_at < w.end_at
    GROUP BY 1
  ),
  spend AS (
    SELECT date_trunc(v_unit, s.day::timestamp)::date AS b, sum(s.spend) AS ad_spend
    FROM ad_spend_daily s
    WHERE s.account_id = v_account AND s.day >= p_from AND s.day <= p_to
    GROUP BY 1
  ),
  sent AS (
    SELECT date_trunc(v_unit, m.created_at AT TIME ZONE w.tz)::date AS b,
           count(*) FILTER (WHERE m.sender_type = 'agent') AS replies,
           count(*) FILTER (WHERE m.ai_generated) AS ai_replies,
           count(*) FILTER (WHERE m.sender_type = 'customer') AS incoming
    FROM messages m
    JOIN conversations cv ON cv.id = m.conversation_id
    WHERE cv.account_id = v_account AND m.created_at >= w.start_at AND m.created_at < w.end_at
      AND m.status <> 'failed'
    GROUP BY 1
  )
  SELECT jsonb_build_object(
    'unit', v_unit,
    'currency', v_currency,
    'points', coalesce(jsonb_agg(jsonb_build_object(
      't', bk.b,
      'leads', coalesce(l.leads, 0),
      'replied', coalesce(l.replied, 0),
      'dealsWon', coalesce(wn.deals_won, 0),
      'revenue', coalesce(wn.revenue, 0),
      'adSpend', coalesce(sp.ad_spend, 0),
      'replies', coalesce(se.replies, 0),
      'aiReplies', coalesce(se.ai_replies, 0),
      'incoming', coalesce(se.incoming, 0)
    ) ORDER BY bk.b), '[]'::jsonb)
  ) INTO v_result
  FROM buckets bk
  LEFT JOIN leads l ON l.b = bk.b
  LEFT JOIN won wn ON wn.b = bk.b
  LEFT JOIN spend sp ON sp.b = bk.b
  LEFT JOIN sent se ON se.b = bk.b;

  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_trend(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_trend(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_trend(DATE, DATE, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- Drill-down: the list behind a number
-- kinds: leads, replied, not_replied, in_pipeline, won_leads (this
-- period's new leads); source (p_key = lead source); campaign (p_key =
-- campaign key); untouched, overdue (now; p_user = owner of the chat,
-- p_key = 'unassigned' for no owner); deals_won (deals won in the period,
-- optionally p_user's).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_drill(
  p_kind TEXT,
  p_from DATE,
  p_to DATE,
  p_tz TEXT DEFAULT 'UTC',
  p_key TEXT DEFAULT NULL,
  p_user UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_me UUID := auth.uid();
  v_manager BOOLEAN;
  w RECORD;
  v_user UUID := p_user;
  v_unassigned BOOLEAN := coalesce(p_key, '') = 'unassigned';
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = v_me;
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('leads', 'replied', 'not_replied', 'in_pipeline', 'won_leads', 'source', 'campaign', 'untouched', 'overdue', 'deals_won') THEN
    RAISE EXCEPTION 'unknown list' USING ERRCODE = '22023';
  END IF;
  v_manager := is_account_member(v_account, 'admin');
  IF NOT v_manager THEN
    -- Agents and viewers: only their own lists of what needs doing.
    IF p_kind NOT IN ('untouched', 'overdue', 'deals_won') THEN
      RAISE EXCEPTION 'only owners and admins can see this list' USING ERRCODE = '42501';
    END IF;
    v_user := v_me;
    v_unassigned := FALSE;
  END IF;
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);

  IF p_kind = 'deals_won' THEN
    WITH rows AS (
      SELECT d.id, d.title, d.value, d.currency, d.closed_at, d.contact_id, d.conversation_id,
             c.name, c.phone, c.lead_source, pr.full_name AS agent
      FROM deals d
      LEFT JOIN contacts c ON c.id = d.contact_id
      LEFT JOIN profiles pr ON pr.id = d.assigned_to
      WHERE d.account_id = v_account AND d.status = 'won'
        AND d.closed_at >= w.start_at AND d.closed_at < w.end_at
        AND (v_user IS NULL OR pr.user_id = v_user)
    )
    SELECT jsonb_build_object(
      'kind', 'deals',
      'total', (SELECT count(*) FROM rows),
      'rows', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'dealId', r.id, 'title', r.title, 'value', r.value, 'currency', r.currency, 'closedAt', r.closed_at,
          'contactId', r.contact_id, 'name', r.name, 'phone', r.phone, 'source', r.lead_source, 'agent', r.agent,
          'conversationId', coalesce(r.conversation_id, (
            SELECT x.id FROM conversations x WHERE x.contact_id = r.contact_id ORDER BY x.last_message_at DESC NULLS LAST LIMIT 1))
        ) ORDER BY r.closed_at DESC)
        FROM (SELECT * FROM rows ORDER BY closed_at DESC LIMIT 500) r
      ), '[]'::jsonb)
    ) INTO v_result;
    RETURN v_result;
  END IF;

  WITH base AS (
    SELECT c.id, c.name, c.phone, c.lead_source, c.created_at, c.first_touched_at, c.next_follow_up_at,
           c.disposition_id, c.follow_up_set_by, cv.id AS conversation_id, cv.assigned_agent_id
    FROM contacts c
    LEFT JOIN LATERAL (
      SELECT x.id, x.assigned_agent_id FROM conversations x
      WHERE x.contact_id = c.id
      ORDER BY x.last_message_at DESC NULLS LAST
      LIMIT 1
    ) cv ON TRUE
    WHERE c.account_id = v_account
      AND CASE
        WHEN p_kind IN ('untouched') THEN c.first_touched_at IS NULL
        WHEN p_kind IN ('overdue') THEN c.next_follow_up_at < now()
          AND (c.disposition_id IS NULL OR c.disposition_id NOT IN (
                SELECT id FROM lead_dispositions WHERE account_id = v_account AND is_closed))
        ELSE c.created_at >= w.start_at AND c.created_at < w.end_at
      END
  ),
  picked AS (
    SELECT b.*, coalesce(b.assigned_agent_id, b.follow_up_set_by) AS owner
    FROM base b
    WHERE CASE p_kind
      WHEN 'replied' THEN b.first_touched_at IS NOT NULL
      WHEN 'not_replied' THEN b.first_touched_at IS NULL
      WHEN 'in_pipeline' THEN EXISTS (SELECT 1 FROM deals d WHERE d.contact_id = b.id)
      WHEN 'won_leads' THEN EXISTS (SELECT 1 FROM deals d WHERE d.contact_id = b.id AND d.status = 'won')
      WHEN 'source' THEN coalesce(b.lead_source, 'unknown') = coalesce(p_key, 'unknown')
      WHEN 'campaign' THEN EXISTS (SELECT 1 FROM report_contact_campaigns(v_account) cc WHERE cc.contact_id = b.id AND cc.ckey = p_key)
      ELSE TRUE
    END
  ),
  rows AS (
    SELECT * FROM picked
    WHERE p_kind NOT IN ('untouched', 'overdue')
       OR (v_unassigned AND owner IS NULL)
       OR (NOT v_unassigned AND (v_user IS NULL OR owner = v_user))
  )
  SELECT jsonb_build_object(
    'kind', 'contacts',
    'total', (SELECT count(*) FROM rows),
    'rows', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'contactId', r.id, 'name', r.name, 'phone', r.phone, 'source', r.lead_source,
        'createdAt', r.created_at, 'firstTouchedAt', r.first_touched_at, 'nextFollowUpAt', r.next_follow_up_at,
        'disposition', (SELECT ld.label FROM lead_dispositions ld WHERE ld.id = r.disposition_id),
        'agent', (SELECT pr.full_name FROM profiles pr WHERE pr.user_id = r.owner),
        'conversationId', r.conversation_id
      ) ORDER BY CASE WHEN p_kind = 'overdue' THEN r.next_follow_up_at END, r.created_at DESC)
      FROM (
        SELECT * FROM rows
        ORDER BY CASE WHEN p_kind = 'overdue' THEN next_follow_up_at END, created_at DESC
        LIMIT 500
      ) r
    ), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_drill(TEXT, DATE, DATE, TEXT, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_drill(TEXT, DATE, DATE, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_drill(TEXT, DATE, DATE, TEXT, TEXT, UUID) TO authenticated;

-- ------------------------------------------------------------
-- Monthly targets
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS report_targets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- NULL = the whole workspace.
  user_id     UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  metric      TEXT NOT NULL CHECK (metric IN ('leads', 'deals_won', 'revenue')),
  monthly     NUMERIC(14,2) NOT NULL CHECK (monthly > 0),
  updated_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (user_id IS NULL OR metric <> 'leads')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_report_targets
  ON report_targets(account_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), metric);

ALTER TABLE report_targets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS report_targets_select ON report_targets;
CREATE POLICY report_targets_select ON report_targets FOR SELECT
  USING (is_account_member(account_id, 'admin')
         OR (is_account_member(account_id) AND (user_id IS NULL OR user_id = auth.uid())));

-- Sets (or with p_monthly NULL / 0 removes) one target. Owners and admins only.
CREATE OR REPLACE FUNCTION public.set_report_target(p_user UUID, p_metric TEXT, p_monthly NUMERIC)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_old NUMERIC;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can set targets' USING ERRCODE = '42501';
  END IF;
  IF p_metric NOT IN ('leads', 'deals_won', 'revenue') OR (p_user IS NOT NULL AND p_metric = 'leads') THEN
    RAISE EXCEPTION 'unknown target' USING ERRCODE = '22023';
  END IF;
  IF p_user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = p_user AND account_id = v_account) THEN
    RAISE EXCEPTION 'not a teammate' USING ERRCODE = '22023';
  END IF;
  IF p_monthly IS NOT NULL AND (p_monthly < 0 OR p_monthly > 999999999999) THEN
    RAISE EXCEPTION 'target out of range' USING ERRCODE = '22023';
  END IF;

  SELECT monthly INTO v_old FROM report_targets
   WHERE account_id = v_account AND user_id IS NOT DISTINCT FROM p_user AND metric = p_metric;

  IF p_monthly IS NULL OR p_monthly = 0 THEN
    DELETE FROM report_targets
     WHERE account_id = v_account AND user_id IS NOT DISTINCT FROM p_user AND metric = p_metric;
  ELSIF v_old IS NULL THEN
    INSERT INTO report_targets (account_id, user_id, metric, monthly, updated_by)
    VALUES (v_account, p_user, p_metric, p_monthly, auth.uid());
  ELSE
    UPDATE report_targets SET monthly = p_monthly, updated_by = auth.uid(), updated_at = now()
     WHERE account_id = v_account AND user_id IS NOT DISTINCT FROM p_user AND metric = p_metric;
  END IF;

  IF v_old IS DISTINCT FROM nullif(p_monthly, 0) THEN
    INSERT INTO activity_log (account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
    VALUES (v_account, auth.uid(), 'updated', 'report_target', NULL,
            left(CASE p_metric WHEN 'leads' THEN 'New leads' WHEN 'deals_won' THEN 'Deals won' ELSE 'Revenue' END
                 || ' target, ' || coalesce((SELECT full_name FROM profiles WHERE user_id = p_user), CASE WHEN p_user IS NULL THEN 'workspace' ELSE 'teammate' END), 120),
            jsonb_build_object('user_id', p_user, 'metric', p_metric,
                               'changes', jsonb_build_object('monthly', jsonb_build_object('from', v_old, 'to', nullif(p_monthly, 0)))));
  END IF;
END;
$$;
ALTER FUNCTION public.set_report_target(UUID, TEXT, NUMERIC) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_report_target(UUID, TEXT, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_report_target(UUID, TEXT, NUMERIC) TO authenticated;

-- Check: expect 1, 1, 1, 1
SELECT
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_trend') AS report_trend,
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_drill') AS report_drill,
  (SELECT count(*) FROM pg_proc WHERE proname = 'set_report_target') AS set_report_target,
  (SELECT count(*) FROM information_schema.tables WHERE table_name = 'report_targets') AS report_targets;
