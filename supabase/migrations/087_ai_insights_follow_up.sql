-- AI Insights (roadmap #18) and AI follow-up (#22), plus usage logging
-- for the in-app help assistant (#21).
--
-- * ai_features: per-workspace switches, off by default.
-- * conversation_insights: intent, sentiment and a one-line summary
--   written when a chat is closed (by /api/ai/insights/cron).
-- * AI follow-up: when a lead goes quiet after our reply, one short,
--   polite nudge inside WhatsApp's 24-hour window, within the
--   workspace's sending hours (by /api/ai/follow-up/cron).
-- Both use the workspace's AI setup and are paid from the AI wallet
-- when that is Metawox AI.

-- ------------------------------------------------------------
-- Switches
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_features (
  account_id            UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  insights_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
  follow_up_enabled     BOOLEAN NOT NULL DEFAULT FALSE,
  follow_up_after_hours INTEGER NOT NULL DEFAULT 4 CHECK (follow_up_after_hours BETWEEN 1 AND 20),
  follow_up_start_hour  INTEGER NOT NULL DEFAULT 9 CHECK (follow_up_start_hour BETWEEN 0 AND 23),
  follow_up_end_hour    INTEGER NOT NULL DEFAULT 20 CHECK (follow_up_end_hour BETWEEN 1 AND 24),
  time_zone             TEXT NOT NULL DEFAULT 'Asia/Kolkata' CHECK (char_length(time_zone) <= 64),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (follow_up_end_hour > follow_up_start_hour)
);
ALTER TABLE ai_features ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_features_select ON ai_features;
DROP POLICY IF EXISTS ai_features_insert ON ai_features;
DROP POLICY IF EXISTS ai_features_update ON ai_features;
CREATE POLICY ai_features_select ON ai_features FOR SELECT USING (is_account_member(account_id));
CREATE POLICY ai_features_insert ON ai_features FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
CREATE POLICY ai_features_update ON ai_features FOR UPDATE USING (is_account_member(account_id, 'admin'));

-- Usage log: new kinds of AI calls.
ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'playground', 'insight', 'follow_up', 'help'));

-- ------------------------------------------------------------
-- Insights
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conversation_insights (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  contact_id      UUID REFERENCES contacts(id) ON DELETE SET NULL,
  closed_at       TIMESTAMPTZ NOT NULL,
  intent          TEXT NOT NULL CHECK (char_length(intent) <= 40),
  sentiment       TEXT NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  summary         TEXT CHECK (summary IS NULL OR char_length(summary) <= 300),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (conversation_id, closed_at)
);
CREATE INDEX IF NOT EXISTS idx_conversation_insights_account ON conversation_insights(account_id, closed_at DESC);
ALTER TABLE conversation_insights ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS conversation_insights_select ON conversation_insights;
CREATE POLICY conversation_insights_select ON conversation_insights FOR SELECT USING (is_account_member(account_id));

-- Closed chats waiting for an insight (server only).
CREATE OR REPLACE FUNCTION public.ai_insight_candidates(p_limit INTEGER DEFAULT 20)
RETURNS TABLE (account_id UUID, conversation_id UUID, contact_id UUID, closed_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT cv.account_id, cv.id, cv.contact_id, cv.closed_at
    FROM conversations cv
    JOIN ai_features f ON f.account_id = cv.account_id AND f.insights_enabled
   WHERE cv.status = 'closed'
     AND EXISTS (SELECT 1 FROM ai_configs a WHERE a.account_id = cv.account_id)
     AND cv.closed_at IS NOT NULL
     AND cv.closed_at > NOW() - INTERVAL '7 days'
     AND cv.closed_at < NOW() - INTERVAL '2 minutes'
     AND NOT EXISTS (SELECT 1 FROM conversation_insights i WHERE i.conversation_id = cv.id AND i.closed_at = cv.closed_at)
     AND (SELECT count(*) FROM messages m WHERE m.conversation_id = cv.id) >= 2
   ORDER BY cv.closed_at
   LIMIT least(greatest(p_limit, 1), 50)
$$;
REVOKE ALL ON FUNCTION public.ai_insight_candidates(INTEGER) FROM PUBLIC, anon, authenticated;

-- Dashboard numbers for the Insights tab (runs with the caller's access).
CREATE OR REPLACE FUNCTION public.insights_overview(p_since TIMESTAMPTZ, p_tz TEXT DEFAULT 'Asia/Kolkata')
RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH conv AS (
    SELECT id, status, closed_at FROM conversations
     WHERE last_message_at >= p_since OR created_at >= p_since OR closed_at >= p_since
  ),
  ins AS (
    SELECT * FROM conversation_insights WHERE closed_at >= p_since
  )
  SELECT jsonb_build_object(
    'conversations', (SELECT count(*) FROM conv),
    'resolved', (SELECT count(*) FROM conv WHERE status = 'closed' AND closed_at >= p_since),
    'analysed', (SELECT count(*) FROM ins),
    'sentiment', (SELECT jsonb_build_object(
        'positive', count(*) FILTER (WHERE sentiment = 'positive'),
        'neutral', count(*) FILTER (WHERE sentiment = 'neutral'),
        'negative', count(*) FILTER (WHERE sentiment = 'negative')) FROM ins),
    'intents', coalesce((SELECT jsonb_agg(jsonb_build_object('intent', intent, 'count', n) ORDER BY n DESC)
                           FROM (SELECT intent, count(*) AS n FROM ins GROUP BY intent) x), '[]'::jsonb),
    'by_day', coalesce((SELECT jsonb_agg(jsonb_build_object('day', d, 'positive', p, 'neutral', nu, 'negative', ng, 'resolved', r) ORDER BY d)
                          FROM (
                            SELECT to_char(closed_at AT TIME ZONE p_tz, 'YYYY-MM-DD') AS d,
                                   count(*) FILTER (WHERE sentiment = 'positive') AS p,
                                   count(*) FILTER (WHERE sentiment = 'neutral') AS nu,
                                   count(*) FILTER (WHERE sentiment = 'negative') AS ng,
                                   count(*) AS r
                              FROM ins GROUP BY 1) y), '[]'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION public.insights_overview(TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.insights_overview(TIMESTAMPTZ, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- Follow-up
-- ------------------------------------------------------------
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ai_follow_up_at TIMESTAMPTZ;

-- Quiet leads due a nudge (server only): our side spoke last, the lead
-- hasn't answered for the workspace's chosen hours, WhatsApp's 24-hour
-- window is still open (with 15 minutes to spare), no nudge since their
-- last message, the chat isn't closed or handed to the AI-off state, the
-- lead's outcome isn't a closed one, and it's within sending hours.
CREATE OR REPLACE FUNCTION public.ai_follow_up_candidates(p_limit INTEGER DEFAULT 20)
RETURNS TABLE (account_id UUID, conversation_id UUID, contact_id UUID, last_customer_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (
    SELECT cv.id, cv.account_id, cv.contact_id, cv.ai_follow_up_at, f.follow_up_after_hours AS after_h,
           f.follow_up_start_hour AS start_h, f.follow_up_end_hour AS end_h, f.time_zone,
           (SELECT max(m.created_at) FROM messages m WHERE m.conversation_id = cv.id AND m.sender_type = 'customer') AS last_customer_at,
           (SELECT m.sender_type FROM messages m WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) AS last_sender,
           (SELECT max(m.created_at) FROM messages m WHERE m.conversation_id = cv.id) AS last_at
      FROM conversations cv
      JOIN ai_features f ON f.account_id = cv.account_id AND f.follow_up_enabled
     WHERE cv.status <> 'closed'
       AND EXISTS (SELECT 1 FROM ai_configs a WHERE a.account_id = cv.account_id)
       AND coalesce(cv.ai_autoreply_disabled, false) = false
       AND cv.last_message_at > NOW() - INTERVAL '24 hours'
  )
  SELECT b.account_id, b.id, b.contact_id, b.last_customer_at
    FROM base b
    LEFT JOIN contacts c ON c.id = b.contact_id
    LEFT JOIN lead_dispositions d ON d.id = c.disposition_id
   WHERE b.last_customer_at IS NOT NULL
     AND b.last_sender IN ('agent', 'bot')
     AND b.last_at <= NOW() - make_interval(hours => b.after_h)
     AND NOW() < b.last_customer_at + INTERVAL '23 hours 45 minutes'
     AND (b.ai_follow_up_at IS NULL OR b.ai_follow_up_at < b.last_customer_at)
     AND coalesce(d.is_closed, false) = false
     AND extract(hour FROM NOW() AT TIME ZONE b.time_zone) >= b.start_h
     AND extract(hour FROM NOW() AT TIME ZONE b.time_zone) < b.end_h
   ORDER BY b.last_at
   LIMIT least(greatest(p_limit, 1), 50)
$$;
REVOKE ALL ON FUNCTION public.ai_follow_up_candidates(INTEGER) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Schedules (same token as the other Metawox schedulers, 078)
-- ------------------------------------------------------------
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname IN ('metawox-ai-insights-cron', 'metawox-ai-follow-up-cron');
SELECT cron.schedule(
  'metawox-ai-insights-cron',
  '*/5 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/ai/insights/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
SELECT cron.schedule(
  'metawox-ai-follow-up-cron',
  '*/10 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/ai/follow-up/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
