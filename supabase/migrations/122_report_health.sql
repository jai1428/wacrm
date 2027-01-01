-- ============================================================
-- 122: Reports — workspace health and wallets (roadmap #73 phase 2)
-- ============================================================
-- * report_health(): for owners and admins. What is left in the
--   message wallet and the AI wallet (top-up and this month's plan
--   credits), what was used in the period, the average per day over the
--   last 30 days and about how many days the balance lasts; the WhatsApp
--   number's state and latest quality rating; broadcast delivery and the
--   most common failure reasons; failed messages by Meta error; failed
--   automations and flows; incoming webhooks, outgoing webhooks, Meta
--   lead forms and AI calls that failed or were blocked.
-- * Cost per ad lead now also counts leads that a Meta lead form or
--   click-to-WhatsApp ad brought in through another route (for example a
--   webhook), not only leads whose source says so.
-- Nothing is stored; safe to run more than once.

CREATE INDEX IF NOT EXISTS idx_automation_logs_account_created ON automation_logs(account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_flow_runs_account_started ON flow_runs(account_id, started_at);
CREATE INDEX IF NOT EXISTS idx_broadcasts_account_created ON broadcasts(account_id, created_at);

-- ------------------------------------------------------------
-- Headline numbers: ad leads include campaign-matched contacts.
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
  from_ads AS (
    SELECT cc.contact_id FROM report_contact_campaigns(p_account) cc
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
    'adLeads', (SELECT count(*) FROM cohort k
                 WHERE report_is_ad_source(k.lead_source) OR k.id IN (SELECT contact_id FROM from_ads)),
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
-- Health (owners and admins)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_health(p_from DATE, p_to DATE, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  w RECORD;
  v_tpc NUMERIC;
  v_price NUMERIC;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'only owners and admins can see workspace health' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);
  SELECT greatest(coalesce(ps.ai_tokens_per_credit, 1000), 1), ps.ai_credit_price_paise
    INTO v_tpc, v_price FROM platform_settings ps LIMIT 1;
  v_tpc := coalesce(v_tpc, 1000);

  WITH usage AS (
    SELECT l.kind,
           -sum(l.charged) FILTER (WHERE l.created_at >= w.start_at AND l.created_at < w.end_at) AS used_period,
           -sum(l.charged) FILTER (WHERE l.created_at >= now() - interval '30 days') AS used_30d
    FROM wallet_ledger l
    WHERE l.account_id = v_account AND l.entry IN ('usage', 'refund')
      AND l.created_at >= least(w.start_at, now() - interval '30 days')
    GROUP BY l.kind
  ),
  wal AS (
    SELECT wt.kind, wt.balance, coalesce(wt.plan_balance, 0) AS plan_balance,
           coalesce(wt.plan_allowance, 0) AS plan_allowance, wt.last_topup_at
    FROM wallets wt WHERE wt.account_id = v_account
  ),
  out_msgs AS (
    SELECT m.status, m.error_code, m.error_title
    FROM messages m
    JOIN conversations cv ON cv.id = m.conversation_id
    WHERE cv.account_id = v_account AND m.sender_type <> 'customer'
      AND m.created_at >= w.start_at AND m.created_at < w.end_at
  ),
  bc AS (
    SELECT b.* FROM broadcasts b
    WHERE b.account_id = v_account AND b.created_at >= w.start_at AND b.created_at < w.end_at
  ),
  alog AS (
    SELECT a.automation_id, a.status, a.error_message, a.created_at
    FROM automation_logs a
    WHERE a.account_id = v_account AND a.created_at >= w.start_at AND a.created_at < w.end_at
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'tokensPerCredit', v_tpc,
    'creditPriceInr', CASE WHEN v_price IS NULL THEN NULL ELSE round(v_price / 100.0, 2) END,
    'wallets', jsonb_build_object(
      'message', jsonb_build_object(
        'balance', round(coalesce((SELECT balance FROM wal WHERE kind = 'message'), 0) / 100.0, 2),
        'usedPeriod', round(coalesce((SELECT used_period FROM usage WHERE kind = 'message'), 0) / 100.0, 2),
        'used30d', round(coalesce((SELECT used_30d FROM usage WHERE kind = 'message'), 0) / 100.0, 2),
        'lastTopupAt', (SELECT last_topup_at FROM wal WHERE kind = 'message')
      ),
      'ai', jsonb_build_object(
        'topupCredits', round(coalesce((SELECT balance FROM wal WHERE kind = 'ai'), 0) / v_tpc, 2),
        'planCredits', round(coalesce((SELECT plan_balance FROM wal WHERE kind = 'ai'), 0) / v_tpc, 2),
        'planAllowance', round(coalesce((SELECT plan_allowance FROM wal WHERE kind = 'ai'), 0) / v_tpc, 2),
        'usedPeriod', round(coalesce((SELECT used_period FROM usage WHERE kind = 'ai'), 0) / v_tpc, 2),
        'used30d', round(coalesce((SELECT used_30d FROM usage WHERE kind = 'ai'), 0) / v_tpc, 2),
        'lastTopupAt', (SELECT last_topup_at FROM wal WHERE kind = 'ai')
      )
    ),
    'number', (
      SELECT jsonb_build_object(
        'status', wc.status,
        'connectedAt', wc.connected_at,
        'registrationError', nullif(left(wc.last_registration_error, 200), ''),
        'quality', (SELECT b.number_quality FROM broadcasts b
                     WHERE b.account_id = v_account AND b.number_quality IS NOT NULL
                     ORDER BY b.number_quality_at DESC NULLS LAST LIMIT 1),
        'qualityAt', (SELECT max(b.number_quality_at) FROM broadcasts b WHERE b.account_id = v_account)
      )
      FROM whatsapp_config wc WHERE wc.account_id = v_account
      ORDER BY wc.updated_at DESC NULLS LAST LIMIT 1
    ),
    'broadcasts', jsonb_build_object(
      'count', (SELECT count(*) FROM bc),
      'recipients', (SELECT coalesce(sum(total_recipients), 0) FROM bc),
      'sent', (SELECT coalesce(sum(sent_count), 0) FROM bc),
      'delivered', (SELECT coalesce(sum(delivered_count), 0) FROM bc),
      'read', (SELECT coalesce(sum(read_count), 0) FROM bc),
      'replied', (SELECT coalesce(sum(replied_count), 0) FROM bc),
      'failed', (SELECT coalesce(sum(failed_count), 0) FROM bc),
      'paused', (SELECT count(*) FROM bc WHERE pause_reason IS NOT NULL),
      'topErrors', coalesce((
        SELECT jsonb_agg(jsonb_build_object('error', e.err, 'count', e.n) ORDER BY e.n DESC)
        FROM (
          SELECT left(coalesce(nullif(r.error_message, ''), 'Unknown'), 160) AS err, count(*) AS n
          FROM broadcast_recipients r JOIN bc ON bc.id = r.broadcast_id
          WHERE r.status = 'failed'
          GROUP BY 1 ORDER BY 2 DESC LIMIT 5
        ) e
      ), '[]'::jsonb)
    ),
    'messages', jsonb_build_object(
      'outgoing', (SELECT count(*) FROM out_msgs),
      'failed', (SELECT count(*) FROM out_msgs WHERE status = 'failed'),
      'topErrors', coalesce((
        SELECT jsonb_agg(jsonb_build_object('code', e.error_code, 'title', e.title, 'count', e.n) ORDER BY e.n DESC)
        FROM (
          SELECT error_code, left(coalesce(max(error_title), ''), 160) AS title, count(*) AS n
          FROM out_msgs WHERE status = 'failed'
          GROUP BY error_code ORDER BY 3 DESC LIMIT 5
        ) e
      ), '[]'::jsonb)
    ),
    'automations', jsonb_build_object(
      'runs', (SELECT count(*) FROM alog),
      'failed', (SELECT count(*) FROM alog WHERE status = 'failed'),
      'partial', (SELECT count(*) FROM alog WHERE status = 'partial'),
      'top', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', x.automation_id, 'name', x.name, 'failed', x.n, 'lastError', x.err, 'lastAt', x.at) ORDER BY x.n DESC)
        FROM (
          SELECT al.automation_id, coalesce(a.name, 'Deleted automation') AS name, count(*) AS n,
                 left((array_agg(al.error_message ORDER BY al.created_at DESC))[1], 160) AS err,
                 max(al.created_at) AS at
          FROM alog al LEFT JOIN automations a ON a.id = al.automation_id
          WHERE al.status IN ('failed', 'partial')
          GROUP BY al.automation_id, a.name
          ORDER BY 3 DESC LIMIT 5
        ) x
      ), '[]'::jsonb)
    ),
    'flows', (
      SELECT jsonb_build_object(
        'runs', count(*),
        'completed', count(*) FILTER (WHERE fr.status = 'completed'),
        'handedOff', count(*) FILTER (WHERE fr.status = 'handed_off'),
        'timedOut', count(*) FILTER (WHERE fr.status = 'timed_out'),
        'failed', count(*) FILTER (WHERE fr.status = 'failed')
      )
      FROM flow_runs fr
      WHERE fr.account_id = v_account AND fr.started_at >= w.start_at AND fr.started_at < w.end_at
    ),
    'incomingHooks', (
      SELECT jsonb_build_object(
        'received', count(*) FILTER (WHERE e.status <> 'sample'),
        'errors', count(*) FILTER (WHERE e.status = 'error'),
        'partial', count(*) FILTER (WHERE e.status = 'partial'),
        'off', count(*) FILTER (WHERE e.status = 'off')
      )
      FROM inbound_hook_events e
      WHERE e.account_id = v_account AND e.received_at >= w.start_at AND e.received_at < w.end_at
    ),
    'outgoingWebhooks', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'host', substring(we.url FROM '^[a-z]+://([^/?#]+)'),
        'active', we.is_active,
        'failures', we.failure_count,
        'lastDeliveryAt', we.last_delivery_at
      ) ORDER BY we.failure_count DESC, we.created_at)
      FROM webhook_endpoints we WHERE we.account_id = v_account
    ), '[]'::jsonb),
    'leadForms', (
      SELECT jsonb_build_object(
        'received', count(*),
        'errors', count(*) FILTER (WHERE l.status = 'error'),
        'noPhone', count(*) FILTER (WHERE l.status = 'no_phone'),
        'partial', count(*) FILTER (WHERE l.status = 'partial'),
        'off', count(*) FILTER (WHERE l.status = 'off')
      )
      FROM lead_ad_leads l
      WHERE l.account_id = v_account AND l.created_at >= w.start_at AND l.created_at < w.end_at
    ),
    'ai', (
      SELECT jsonb_build_object(
        'calls', count(*),
        'failed', count(*) FILTER (WHERE u.status = 'failed'),
        'blocked', count(*) FILTER (WHERE u.status = 'blocked')
      )
      FROM ai_usage_log u
      WHERE u.account_id = v_account AND u.created_at >= w.start_at AND u.created_at < w.end_at
    )
  ) INTO v_result;

  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_health(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_health(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_health(DATE, DATE, TEXT) TO authenticated;

-- Check: expect 1, 1
SELECT
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_health') AS report_health,
  (SELECT count(*) FROM pg_proc WHERE proname = 'report_business_totals') AS report_business_totals;
