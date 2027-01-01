-- ============================================================
-- 118: AI usage controls and a complete AI log (roadmap #80)
-- ============================================================
-- Every AI call a workspace makes is logged, so the workspace and the
-- platform can look back at exactly what was used if there is ever a
-- question about a charge:
-- * ai_usage_log gains who asked (null = automatic), the channel, the
--   result (ok / failed / blocked by a control), the error, the tokens
--   taken from the AI wallet and a few details. Newer kinds of AI use
--   (suggested replies, briefs, knowledge search, voice) get their own
--   names. Rows can no longer be changed or removed, except when the
--   whole workspace is deleted.
-- * ai_controls: per workspace, which AI tools each role may use, a
--   monthly AI limit for the workspace and per tool, a daily limit per
--   person, and platform limits that only the platform admin can set.
-- * ai_usage_totals / ai_usage_summary: usage so far for the limits and
--   for the usage screens, added up in the database.
-- * notifications.type gains 'ai_limit' (80% and 100% of a limit).
-- Safe to run more than once.

-- ------------------------------------------------------------
-- The log
-- ------------------------------------------------------------
ALTER TABLE ai_usage_log ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE ai_usage_log ADD COLUMN IF NOT EXISTS channel TEXT;
ALTER TABLE ai_usage_log ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ok';
ALTER TABLE ai_usage_log ADD COLUMN IF NOT EXISTS error TEXT;
ALTER TABLE ai_usage_log ADD COLUMN IF NOT EXISTS wallet_tokens BIGINT NOT NULL DEFAULT 0;
ALTER TABLE ai_usage_log ADD COLUMN IF NOT EXISTS details JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_status_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_status_check
  CHECK (status IN ('ok', 'failed', 'blocked'));

ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'suggest', 'brief', 'playground', 'insight', 'follow_up',
                  'help', 'web_chat', 'translate', 'intent', 'knowledge', 'voice'));

-- A use blocked by a control happens before any AI is picked.
ALTER TABLE ai_usage_log ALTER COLUMN provider DROP NOT NULL;
ALTER TABLE ai_usage_log ALTER COLUMN model DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_usage_log_account_user_created
  ON ai_usage_log(account_id, user_id, created_at DESC);

-- Append-only, like the wallet ledger.
CREATE OR REPLACE FUNCTION ai_usage_log_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Allowed only when the whole workspace is deleted (cascade).
    IF EXISTS (SELECT 1 FROM accounts WHERE id = OLD.account_id) THEN
      RAISE EXCEPTION 'ai_usage_log is append-only';
    END IF;
    RETURN OLD;
  END IF;
  -- ON DELETE SET NULL of a removed chat or person is the only change allowed.
  IF NEW.id = OLD.id AND NEW.account_id = OLD.account_id AND NEW.mode = OLD.mode
     AND NEW.total_tokens = OLD.total_tokens AND NEW.wallet_tokens = OLD.wallet_tokens
     AND NEW.status = OLD.status AND NEW.created_at = OLD.created_at
     AND (NEW.conversation_id IS NOT DISTINCT FROM OLD.conversation_id OR NEW.conversation_id IS NULL)
     AND (NEW.user_id IS NOT DISTINCT FROM OLD.user_id OR NEW.user_id IS NULL) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'ai_usage_log is append-only';
END $$;
DROP TRIGGER IF EXISTS ai_usage_log_immutable ON ai_usage_log;
CREATE TRIGGER ai_usage_log_immutable
  BEFORE UPDATE OR DELETE ON ai_usage_log
  FOR EACH ROW EXECUTE FUNCTION ai_usage_log_immutable();

-- ------------------------------------------------------------
-- Controls
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_controls (
  account_id               UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  -- { "suggest": "everyone" | "admins" | "off", ... } for tools a person uses.
  feature_access           JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Monthly limit for all AI use, in AI credits. Null = no limit.
  monthly_cap_credits      INTEGER CHECK (monthly_cap_credits IS NULL OR monthly_cap_credits > 0),
  -- { "auto_reply": 500, ... } monthly limit per tool, in credits.
  feature_caps             JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Daily limit per person for the tools they use themselves, in credits.
  person_daily_cap_credits INTEGER CHECK (person_daily_cap_credits IS NULL OR person_daily_cap_credits > 0),
  -- 'stop': AI stops at a limit. 'alert': only notify.
  at_cap                   TEXT NOT NULL DEFAULT 'stop' CHECK (at_cap IN ('stop', 'alert')),
  -- Months and days for the limits are counted in this time zone.
  time_zone                TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  -- Highest alert sent this period ('2027-01', 80 or 100), so each is sent once.
  alert_period             TEXT,
  alert_level              SMALLINT NOT NULL DEFAULT 0,
  updated_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Set only by the platform admin.
  platform_blocked         BOOLEAN NOT NULL DEFAULT FALSE,
  platform_cap_credits     INTEGER CHECK (platform_cap_credits IS NULL OR platform_cap_credits > 0),
  platform_note            TEXT,
  platform_updated_at      TIMESTAMPTZ
);
ALTER TABLE ai_controls ENABLE ROW LEVEL SECURITY;
-- Every member reads them (the app hides tools a role may not use).
-- Changes go through the server after a role check; no write policies.
DROP POLICY IF EXISTS ai_controls_select ON ai_controls;
CREATE POLICY ai_controls_select ON ai_controls FOR SELECT USING (is_account_member(account_id));

-- ------------------------------------------------------------
-- Usage so far, for the limits (server only)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION ai_usage_totals(
  p_account_id UUID,
  p_mode       TEXT,
  p_user_id    UUID,
  p_time_zone  TEXT DEFAULT 'Asia/Kolkata'
) RETURNS TABLE (month_tokens BIGINT, mode_month_tokens BIGINT, user_day_tokens BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH b AS (
    SELECT (date_trunc('month', now() AT TIME ZONE p_time_zone) AT TIME ZONE p_time_zone) AS month_start,
           (date_trunc('day', now() AT TIME ZONE p_time_zone) AT TIME ZONE p_time_zone) AS day_start
  )
  SELECT
    -- Ask Metawox (help) is free and never counts towards a limit.
    COALESCE(SUM(l.total_tokens) FILTER (WHERE l.mode <> 'help'), 0)::BIGINT,
    COALESCE(SUM(l.total_tokens) FILTER (WHERE l.mode = p_mode), 0)::BIGINT,
    COALESCE(SUM(l.total_tokens) FILTER (WHERE l.mode <> 'help' AND p_user_id IS NOT NULL AND l.user_id = p_user_id AND l.created_at >= b.day_start), 0)::BIGINT
  FROM b
  LEFT JOIN ai_usage_log l
    ON l.account_id = p_account_id AND l.status = 'ok' AND l.created_at >= b.month_start
$$;
REVOKE ALL ON FUNCTION ai_usage_totals(UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ai_usage_totals(UUID, TEXT, UUID, TEXT) TO service_role;

-- ------------------------------------------------------------
-- Usage screens: totals grouped in the database (owners/admins)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION ai_usage_summary(
  p_account_id UUID,
  p_since      TIMESTAMPTZ,
  p_until      TIMESTAMPTZ DEFAULT NOW(),
  p_time_zone  TEXT DEFAULT 'Asia/Kolkata'
) RETURNS TABLE (
  day TEXT, mode TEXT, user_id UUID, channel TEXT, provider TEXT, model TEXT, status TEXT,
  calls BIGINT, prompt_tokens BIGINT, completion_tokens BIGINT, total_tokens BIGINT, wallet_tokens BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND NOT is_account_member(p_account_id, 'admin') THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  RETURN QUERY
  SELECT to_char((l.created_at AT TIME ZONE p_time_zone)::date, 'YYYY-MM-DD'),
         l.mode, l.user_id, l.channel, l.provider, l.model, l.status,
         COUNT(*)::BIGINT,
         COALESCE(SUM(l.prompt_tokens), 0)::BIGINT,
         COALESCE(SUM(l.completion_tokens), 0)::BIGINT,
         COALESCE(SUM(l.total_tokens), 0)::BIGINT,
         COALESCE(SUM(l.wallet_tokens), 0)::BIGINT
  FROM ai_usage_log l
  WHERE l.account_id = p_account_id AND l.created_at >= p_since AND l.created_at < p_until
  GROUP BY 1, 2, 3, 4, 5, 6, 7;
END $$;
REVOKE ALL ON FUNCTION ai_usage_summary(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ai_usage_summary(UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO authenticated, service_role;

-- Platform admin: AI use per workspace since a date (server only).
CREATE OR REPLACE FUNCTION ai_usage_by_account(p_since TIMESTAMPTZ)
RETURNS TABLE (account_id UUID, calls BIGINT, total_tokens BIGINT, wallet_tokens BIGINT, failed BIGINT, blocked BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.account_id,
         COUNT(*) FILTER (WHERE l.status = 'ok')::BIGINT,
         COALESCE(SUM(l.total_tokens) FILTER (WHERE l.status = 'ok'), 0)::BIGINT,
         COALESCE(SUM(l.wallet_tokens), 0)::BIGINT,
         COUNT(*) FILTER (WHERE l.status = 'failed')::BIGINT,
         COUNT(*) FILTER (WHERE l.status = 'blocked')::BIGINT
  FROM ai_usage_log l
  WHERE l.created_at >= p_since
  GROUP BY l.account_id
$$;
REVOKE ALL ON FUNCTION ai_usage_by_account(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ai_usage_by_account(TIMESTAMPTZ) TO service_role;

-- ------------------------------------------------------------
-- Alerts
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request',
                  'broadcast_paused', 'ai_limit'));

-- Check after running (expect 6, 1, 3):
-- SELECT
--   (SELECT count(*) FROM information_schema.columns WHERE table_name = 'ai_usage_log'
--     AND column_name IN ('user_id','channel','status','error','wallet_tokens','details')),
--   (SELECT count(*) FROM information_schema.tables WHERE table_name = 'ai_controls'),
--   (SELECT count(*) FROM pg_proc WHERE proname IN ('ai_usage_totals','ai_usage_summary','ai_usage_by_account'));
