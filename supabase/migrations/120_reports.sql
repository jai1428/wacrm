-- ============================================================
-- 120: Reports hub, phase 1 (roadmap #73)
-- ============================================================
-- One Reports page with a view for each role, added up in the database:
-- * report_business(): for owners and admins. Leads → replied → in the
--   pipeline → won for the leads that came in during the period, money
--   won, open pipeline by stage, leads and revenue by source and by ad
--   campaign with the ad spend and cost per lead, and what the workspace
--   spent (ads, WhatsApp message fees, AI) against what it won. Every
--   headline number also comes for the period before, to compare.
-- * report_team(): for owners and admins, every teammate's numbers
--   (chats, replies and reply time, untouched leads, follow-ups due and
--   overdue, outcomes set, deals won and their value, calls) and each
--   team's totals. Agents and viewers get only their own row.
-- Periods are whole days in the viewer's time zone, up to a year long.
-- Nothing is stored; safe to run more than once.

CREATE INDEX IF NOT EXISTS idx_contact_events_account_created
  ON contact_events(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contacts_account_created
  ON contacts(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_deals_account_assigned
  ON deals(account_id, assigned_to);
CREATE INDEX IF NOT EXISTS idx_whatsapp_calls_account_agent
  ON whatsapp_calls(account_id, agent_id, created_at);

-- ------------------------------------------------------------
-- The period: whole local days [p_from, p_to], and the same length
-- just before it.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_window(p_from DATE, p_to DATE, p_tz TEXT)
RETURNS TABLE (tz TEXT, start_at TIMESTAMPTZ, end_at TIMESTAMPTZ, prev_start TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_tz TEXT := 'UTC';
BEGIN
  IF p_tz IS NOT NULL THEN
    BEGIN
      PERFORM now() AT TIME ZONE p_tz;
      v_tz := p_tz;
    EXCEPTION WHEN invalid_parameter_value THEN
      v_tz := 'UTC';
    END;
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'choose a period of up to one year' USING ERRCODE = '22023';
  END IF;
  tz := v_tz;
  start_at := p_from::timestamp AT TIME ZONE v_tz;
  end_at := (p_to + 1)::timestamp AT TIME ZONE v_tz;
  prev_start := start_at - (end_at - start_at);
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.report_window(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_window(DATE, DATE, TEXT) TO authenticated, service_role;

-- Lead sources that come from paid ads (for cost per lead).
CREATE OR REPLACE FUNCTION public.report_is_ad_source(p_source TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(p_source, '') IN ('whatsapp_ad', 'facebook_lead_form', 'instagram_lead_form');
$$;

-- ------------------------------------------------------------
-- Headline numbers for one window. Only report_business calls it.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_business_totals(
  p_account UUID,
  p_start TIMESTAMPTZ,
  p_end TIMESTAMPTZ,
  p_tz TEXT,
  p_currency TEXT,
  p_tokens_per_credit NUMERIC,
  p_credit_paise NUMERIC
) RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH cohort AS (
    SELECT c.id, c.first_touched_at, c.lead_source
    FROM contacts c
    WHERE c.account_id = p_account AND c.created_at >= p_start AND c.created_at < p_end
  ),
  won AS (
    SELECT d.value, d.currency
    FROM deals d
    WHERE d.account_id = p_account AND d.status = 'won'
      AND d.closed_at >= p_start AND d.closed_at < p_end
  ),
  ledger AS (
    SELECT w.kind, -sum(w.charged) AS used
    FROM wallet_ledger w
    WHERE w.account_id = p_account AND w.entry IN ('usage', 'refund')
      AND w.created_at >= p_start AND w.created_at < p_end
    GROUP BY w.kind
  )
  SELECT jsonb_build_object(
    'leads', (SELECT count(*) FROM cohort),
    'replied', (SELECT count(*) FROM cohort WHERE first_touched_at IS NOT NULL),
    'inPipeline', (SELECT count(*) FROM cohort k WHERE EXISTS (SELECT 1 FROM deals d WHERE d.contact_id = k.id)),
    'wonLeads', (SELECT count(*) FROM cohort k WHERE EXISTS (SELECT 1 FROM deals d WHERE d.contact_id = k.id AND d.status = 'won')),
    'adLeads', (SELECT count(*) FROM cohort WHERE report_is_ad_source(lead_source)),
    'dealsWon', (SELECT count(*) FROM won),
    'revenue', (SELECT coalesce(sum(value), 0) FROM won WHERE coalesce(currency, p_currency) = p_currency),
    'adSpend', (
      SELECT coalesce(sum(s.spend), 0)
      FROM ad_spend_daily s
      WHERE s.account_id = p_account
        AND s.day >= (p_start AT TIME ZONE p_tz)::date
        AND s.day < (p_end AT TIME ZONE p_tz)::date
    ),
    'messageFees', round(coalesce((SELECT used FROM ledger WHERE kind = 'message'), 0) / 100.0, 2),
    'aiCredits', round(coalesce((SELECT used FROM ledger WHERE kind = 'ai'), 0) / greatest(p_tokens_per_credit, 1), 2),
    'aiSpend', round(coalesce((SELECT used FROM ledger WHERE kind = 'ai'), 0)
                     / greatest(p_tokens_per_credit, 1) * coalesce(p_credit_paise, 0) / 100.0, 2)
  );
$$;
ALTER FUNCTION public.report_business_totals(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_business_totals(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, NUMERIC, NUMERIC)
  FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Business report (owners and admins)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_business(p_from DATE, p_to DATE, p_tz TEXT DEFAULT 'UTC')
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
  v_tpc NUMERIC;
  v_price NUMERIC;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can see business reports' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);
  SELECT coalesce(a.default_currency, 'INR') INTO v_currency FROM accounts a WHERE a.id = v_account;
  SELECT ps.ai_tokens_per_credit, ps.ai_credit_price_paise INTO v_tpc, v_price FROM platform_settings ps LIMIT 1;

  WITH ad_map AS (
    SELECT DISTINCT ON (s.ad_id) s.ad_id, s.campaign_id, s.campaign_name
    FROM ad_spend_daily s
    WHERE s.account_id = v_account AND s.ad_id IS NOT NULL
    ORDER BY s.ad_id, s.day DESC
  ),
  -- First ad that brought each contact: a lead form, or a click-to-WhatsApp ad.
  touch AS (
    SELECT l.contact_id, l.campaign_id, l.campaign_name, l.created_at AS at
    FROM lead_ad_leads l
    WHERE l.account_id = v_account AND l.contact_id IS NOT NULL
    UNION ALL
    SELECT ac.contact_id, m.campaign_id,
           coalesce(m.campaign_name, nullif(ac.headline, '')), coalesce(ac.clicked_at, ac.created_at)
    FROM ad_clicks ac
    LEFT JOIN ad_map m ON m.ad_id = ac.source_id
    WHERE ac.account_id = v_account AND ac.contact_id IS NOT NULL
  ),
  contact_campaign AS (
    SELECT DISTINCT ON (contact_id) contact_id,
           coalesce(campaign_id, 'name:' || coalesce(campaign_name, '')) AS ckey,
           campaign_id, campaign_name
    FROM touch
    ORDER BY contact_id, at
  ),
  cohort AS (
    SELECT c.id, c.first_touched_at, coalesce(c.lead_source, 'unknown') AS source,
           EXISTS (SELECT 1 FROM deals d WHERE d.contact_id = c.id AND d.status = 'won') AS is_won
    FROM contacts c
    WHERE c.account_id = v_account AND c.created_at >= w.start_at AND c.created_at < w.end_at
  ),
  won AS (
    SELECT d.contact_id, d.value, coalesce(d.currency, v_currency) = v_currency AS same_currency
    FROM deals d
    WHERE d.account_id = v_account AND d.status = 'won'
      AND d.closed_at >= w.start_at AND d.closed_at < w.end_at
  ),
  by_source AS (
    SELECT s.source,
           coalesce(k.leads, 0) AS leads, coalesce(k.replied, 0) AS replied, coalesce(k.won_leads, 0) AS won_leads,
           coalesce(r.deals_won, 0) AS deals_won, coalesce(r.revenue, 0) AS revenue
    FROM (
      SELECT source FROM cohort
      UNION
      SELECT coalesce(c.lead_source, 'unknown') FROM won JOIN contacts c ON c.id = won.contact_id
    ) s
    LEFT JOIN (
      SELECT source, count(*) AS leads,
             count(*) FILTER (WHERE first_touched_at IS NOT NULL) AS replied,
             count(*) FILTER (WHERE is_won) AS won_leads
      FROM cohort GROUP BY source
    ) k ON k.source = s.source
    LEFT JOIN (
      SELECT coalesce(c.lead_source, 'unknown') AS source, count(*) AS deals_won,
             sum(won.value) FILTER (WHERE won.same_currency) AS revenue
      FROM won JOIN contacts c ON c.id = won.contact_id
      GROUP BY 1
    ) r ON r.source = s.source
  ),
  spend AS (
    SELECT coalesce(s.campaign_id, 'name:' || coalesce(s.campaign_name, '')) AS ckey,
           max(s.campaign_name) AS name, sum(s.spend) AS spend, sum(s.clicks) AS clicks,
           sum(coalesce(s.meta_leads, 0)) AS meta_leads
    FROM ad_spend_daily s
    WHERE s.account_id = v_account
      AND s.day >= p_from AND s.day <= p_to
    GROUP BY 1
  ),
  camp_leads AS (
    SELECT cc.ckey, max(cc.campaign_name) AS name,
           count(*) AS leads, count(*) FILTER (WHERE k.is_won) AS won_leads
    FROM cohort k JOIN contact_campaign cc ON cc.contact_id = k.id
    GROUP BY cc.ckey
  ),
  camp_won AS (
    SELECT cc.ckey, count(*) AS deals_won, sum(won.value) FILTER (WHERE won.same_currency) AS revenue
    FROM won JOIN contact_campaign cc ON cc.contact_id = won.contact_id
    GROUP BY cc.ckey
  ),
  by_campaign AS (
    SELECT coalesce(sp.ckey, cl.ckey, cw.ckey) AS ckey,
           coalesce(sp.name, cl.name) AS name,
           coalesce(cl.leads, 0) AS leads, coalesce(cl.won_leads, 0) AS won_leads,
           coalesce(cw.deals_won, 0) AS deals_won, coalesce(cw.revenue, 0) AS revenue,
           coalesce(sp.spend, 0) AS spend, coalesce(sp.clicks, 0) AS clicks, coalesce(sp.meta_leads, 0) AS meta_leads
    FROM spend sp
    FULL JOIN camp_leads cl ON cl.ckey = sp.ckey
    FULL JOIN camp_won cw ON cw.ckey = coalesce(sp.ckey, cl.ckey)
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'currency', v_currency,
    'adCurrency', (SELECT max(s.currency) FROM ad_spend_daily s WHERE s.account_id = v_account),
    'walletCurrency', 'INR',
    'current', report_business_totals(v_account, w.start_at, w.end_at, w.tz, v_currency, v_tpc, v_price),
    'previous', report_business_totals(v_account, w.prev_start, w.start_at, w.tz, v_currency, v_tpc, v_price),
    'openPipeline', (
      SELECT jsonb_build_object('deals', count(*),
                                'value', coalesce(sum(d.value) FILTER (WHERE coalesce(d.currency, v_currency) = v_currency), 0))
      FROM deals d WHERE d.account_id = v_account AND d.status = 'open'
    ),
    'otherCurrencyDeals', (
      SELECT count(*) FROM deals d
      WHERE d.account_id = v_account AND coalesce(d.currency, v_currency) <> v_currency
        AND (d.status = 'open' OR (d.status = 'won' AND d.closed_at >= w.start_at AND d.closed_at < w.end_at))
    ),
    'bySource', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'source', source, 'leads', leads, 'replied', replied, 'wonLeads', won_leads,
        'dealsWon', deals_won, 'revenue', revenue
      ) ORDER BY leads DESC, revenue DESC, source)
      FROM by_source
    ), '[]'::jsonb),
    'byCampaign', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'key', ckey, 'name', coalesce(nullif(name, ''), 'Unnamed campaign'),
        'leads', leads, 'wonLeads', won_leads, 'dealsWon', deals_won, 'revenue', revenue,
        'spend', spend, 'clicks', clicks, 'metaLeads', meta_leads
      ) ORDER BY spend DESC, leads DESC)
      FROM (SELECT * FROM by_campaign ORDER BY spend DESC, leads DESC LIMIT 100) x
    ), '[]'::jsonb),
    'pipeline', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'pipeline', p.name, 'stage', st.name, 'deals', g.deals, 'value', g.value
      ) ORDER BY p.name, st.position)
      FROM (
        SELECT d.stage_id, count(*) AS deals,
               coalesce(sum(d.value) FILTER (WHERE coalesce(d.currency, v_currency) = v_currency), 0) AS value
        FROM deals d
        WHERE d.account_id = v_account AND d.status = 'open'
        GROUP BY d.stage_id
      ) g
      JOIN pipeline_stages st ON st.id = g.stage_id
      JOIN pipelines p ON p.id = st.pipeline_id
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_business(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_business(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_business(DATE, DATE, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- Team report (owners and admins see everyone; others see themselves)
-- deals.assigned_to points at profiles.id; everything else at the user id.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_team(p_from DATE, p_to DATE, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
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
  v_currency TEXT;
  v_target INTEGER;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = v_me;
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;
  v_manager := is_account_member(v_account, 'admin');
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);
  SELECT coalesce(a.default_currency, 'INR'), coalesce(a.reply_target_minutes, 5)
    INTO v_currency, v_target
    FROM accounts a WHERE a.id = v_account;

  WITH members AS (
    SELECT p.id AS profile_id, p.user_id, p.full_name, p.avatar_url, p.account_role::text AS role
    FROM profiles p
    WHERE p.account_id = v_account AND (v_manager OR p.user_id = v_me)
  ),
  msgs AS (
    SELECT m.id, m.conversation_id, m.sender_type, m.sender_id, m.ai_generated, m.status, m.created_at
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.created_at >= w.start_at - interval '1 day'
      AND m.created_at < w.end_at
  ),
  streams AS (
    SELECT conversation_id, created_at, sender_type = 'customer' AS is_customer,
           lag(sender_type = 'customer') OVER (PARTITION BY conversation_id ORDER BY created_at, id) AS prev_customer
    FROM msgs
    WHERE sender_type = 'customer' OR (sender_type = 'agent' AND status <> 'failed')
  ),
  -- Each time a customer starts waiting, who answered and how long it took.
  turns AS (
    SELECT r.sender_id AS agent, extract(epoch FROM r.created_at - s.created_at) / 60.0 AS minutes
    FROM streams s
    CROSS JOIN LATERAL (
      SELECT m2.sender_id, m2.created_at
      FROM msgs m2
      WHERE m2.conversation_id = s.conversation_id
        AND m2.created_at > s.created_at
        AND m2.sender_type = 'agent' AND m2.status <> 'failed'
      ORDER BY m2.created_at, m2.id
      LIMIT 1
    ) r
    WHERE s.is_customer AND s.prev_customer IS NOT TRUE
      AND s.created_at >= w.start_at AND s.created_at < w.end_at
  ),
  -- Who looks after each contact: the agent on its latest chat, or whoever set its follow-up.
  keepers AS (
    SELECT c.id AS contact_id, c.first_touched_at, c.next_follow_up_at, c.disposition_id,
           coalesce(cv.assigned_agent_id, c.follow_up_set_by) AS agent
    FROM contacts c
    LEFT JOIN LATERAL (
      SELECT x.assigned_agent_id FROM conversations x
      WHERE x.contact_id = c.id
      ORDER BY x.last_message_at DESC NULLS LAST
      LIMIT 1
    ) cv ON TRUE
    WHERE c.account_id = v_account
      AND (c.next_follow_up_at IS NOT NULL OR c.first_touched_at IS NULL)
  ),
  closed_dispositions AS (
    SELECT id, lower(label) IN ('converted', 'won', 'closed won', 'sale', 'sold', 'order placed') AS is_win
    FROM lead_dispositions WHERE account_id = v_account AND is_closed
  ),
  events AS (
    SELECT e.actor_user_id AS agent, e.kind, e.detail
    FROM contact_events e
    WHERE e.account_id = v_account AND e.created_at >= w.start_at AND e.created_at < w.end_at
      AND e.kind IN ('follow_up', 'disposition') AND e.actor_user_id IS NOT NULL
  ),
  stats AS (
    SELECT mb.user_id,
      (SELECT count(*) FROM conversations c
        WHERE c.account_id = v_account AND c.assigned_agent_id = mb.user_id AND c.status <> 'closed') AS open_chats,
      (SELECT count(*) FROM conversations c
        WHERE c.account_id = v_account AND c.assigned_agent_id = mb.user_id
          AND c.created_at >= w.start_at AND c.created_at < w.end_at) AS new_chats,
      (SELECT count(*) FROM msgs m
        WHERE m.sender_type = 'agent' AND m.sender_id = mb.user_id AND m.status <> 'failed'
          AND m.created_at >= w.start_at) AS replies,
      (SELECT count(*) FROM turns t WHERE t.agent = mb.user_id) AS answered,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) FROM turns t WHERE t.agent = mb.user_id) AS median_minutes,
      (SELECT count(*) FROM turns t WHERE t.agent = mb.user_id AND t.minutes > v_target) AS over_target,
      (SELECT count(*) FROM keepers o WHERE o.agent = mb.user_id AND o.first_touched_at IS NULL) AS untouched,
      (SELECT count(*) FROM keepers o
        WHERE o.agent = mb.user_id AND o.next_follow_up_at >= w.start_at AND o.next_follow_up_at < least(w.end_at, now())) AS follow_ups_due,
      (SELECT count(*) FROM keepers o
        WHERE o.agent = mb.user_id AND o.next_follow_up_at < now()
          AND (o.disposition_id IS NULL OR o.disposition_id NOT IN (SELECT id FROM closed_dispositions))) AS follow_ups_overdue,
      (SELECT count(*) FROM events e WHERE e.agent = mb.user_id AND e.kind = 'follow_up' AND e.detail ->> 'at' IS NOT NULL) AS follow_ups_set,
      (SELECT count(*) FROM events e WHERE e.agent = mb.user_id AND e.kind = 'disposition' AND e.detail ->> 'to' IS NOT NULL) AS outcomes,
      (SELECT count(*) FROM events e
        WHERE e.agent = mb.user_id AND e.kind = 'disposition'
          AND lower(e.detail ->> 'to') IN ('converted', 'won', 'closed won', 'sale', 'sold', 'order placed')) AS converted,
      (SELECT count(*) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'won'
          AND d.closed_at >= w.start_at AND d.closed_at < w.end_at) AS deals_won,
      (SELECT coalesce(sum(d.value), 0) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'won'
          AND d.closed_at >= w.start_at AND d.closed_at < w.end_at
          AND coalesce(d.currency, v_currency) = v_currency) AS won_value,
      (SELECT count(*) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'lost'
          AND d.closed_at >= w.start_at AND d.closed_at < w.end_at) AS deals_lost,
      (SELECT coalesce(sum(d.value), 0) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'open'
          AND coalesce(d.currency, v_currency) = v_currency) AS open_value,
      (SELECT count(*) FROM whatsapp_calls k
        WHERE k.account_id = v_account AND k.agent_id = mb.user_id
          AND coalesce(k.started_at, k.created_at) >= w.start_at AND coalesce(k.started_at, k.created_at) < w.end_at) AS calls,
      (SELECT coalesce(sum(k.duration_sec), 0) / 60.0 FROM whatsapp_calls k
        WHERE k.account_id = v_account AND k.agent_id = mb.user_id
          AND coalesce(k.started_at, k.created_at) >= w.start_at AND coalesce(k.started_at, k.created_at) < w.end_at) AS call_minutes
    FROM members mb
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'currency', v_currency,
    'replyTargetMinutes', v_target,
    'manager', v_manager,
    'members', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'userId', mb.user_id, 'name', mb.full_name, 'avatarUrl', mb.avatar_url, 'role', mb.role,
        'openChats', s.open_chats, 'newChats', s.new_chats, 'replies', s.replies,
        'answered', s.answered, 'medianMinutes', round(s.median_minutes::numeric, 1), 'overTarget', s.over_target,
        'untouched', s.untouched, 'followUpsDue', s.follow_ups_due, 'followUpsOverdue', s.follow_ups_overdue,
        'followUpsSet', s.follow_ups_set, 'outcomes', s.outcomes, 'converted', s.converted,
        'dealsWon', s.deals_won, 'wonValue', s.won_value, 'dealsLost', s.deals_lost, 'openValue', s.open_value,
        'calls', s.calls, 'callMinutes', round(s.call_minutes, 1)
      ) ORDER BY s.won_value DESC, s.deals_won DESC, s.replies DESC, mb.full_name NULLS LAST)
      FROM members mb JOIN stats s ON s.user_id = mb.user_id
    ), '[]'::jsonb),
    'teams', CASE WHEN v_manager THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name,
        'memberIds', coalesce((SELECT jsonb_agg(tm.user_id) FROM team_members tm WHERE tm.team_id = t.id), '[]'::jsonb),
        'medianMinutes', (
          SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY tr.minutes)::numeric, 1)
          FROM turns tr JOIN team_members tm ON tm.user_id = tr.agent AND tm.team_id = t.id
        )
      ) ORDER BY t.name)
      FROM teams t WHERE t.account_id = v_account
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'unassigned', CASE WHEN v_manager THEN jsonb_build_object(
      'openChats', (SELECT count(*) FROM conversations c
                     WHERE c.account_id = v_account AND c.assigned_agent_id IS NULL AND c.status <> 'closed'),
      'untouched', (SELECT count(*) FROM keepers o WHERE o.agent IS NULL AND o.first_touched_at IS NULL),
      'followUpsOverdue', (SELECT count(*) FROM keepers o
                            WHERE o.agent IS NULL AND o.next_follow_up_at < now()
                              AND (o.disposition_id IS NULL OR o.disposition_id NOT IN (SELECT id FROM closed_dispositions)))
    ) END,
    'ai', CASE WHEN v_manager THEN jsonb_build_object(
      'replies', (SELECT count(*) FROM msgs m WHERE m.ai_generated AND m.status <> 'failed' AND m.created_at >= w.start_at)
    ) END
  ) INTO v_result;

  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_team(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_team(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_team(DATE, DATE, TEXT) TO authenticated;

-- Check: expect 1, 1, 1
SELECT
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_window') AS report_window,
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_business') AS report_business,
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_team') AS report_team;
