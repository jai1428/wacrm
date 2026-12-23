-- ============================================================
-- 072: Template fee, billing safety checks, monthly AI credits
--
-- 1. Meta rate card (meta_rates), keyed by the recipient's dialling
--    prefix ("91" India, "971" UAE, ...) and message category. The
--    Metawox fee is message_fee_pct of Meta's rate, taken from the
--    message wallet once per delivered billable template.
--    The message wallet is now kept in 1/100 paise (Rs 1 = 10,000)
--    so a fee of Rs 0.0863 is charged exactly. All balances are zero
--    today, so no conversion is needed.
-- 2. Billing switches: message_wallet_enforced (stop template sends
--    at zero; off until online payments are live), platform_waba_ids
--    (Meta accounts that belong to Metawox/Growwlisting; customers
--    cannot connect numbers on them) and subscriptions.is_internal
--    (Metawox's own workspaces: no fees, may use platform numbers).
-- 3. Monthly AI credits included in each plan
--    (plans.limits.ai_credits_per_month). They reset every month,
--    are spent before top-up credits, and never carry over.
-- ============================================================

-- ------------------------------------------------------------
-- Settings and switches
-- ------------------------------------------------------------
ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS message_wallet_enforced BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS platform_waba_ids TEXT[] NOT NULL DEFAULT '{}';

UPDATE platform_settings
   SET platform_waba_ids = ARRAY['2390219771448926']
 WHERE id = 1 AND platform_waba_ids = '{}';

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

-- Workspaces of the Metawox team are internal.
UPDATE subscriptions s SET is_internal = TRUE
  FROM profiles p
  JOIN platform_admins pa ON pa.user_id = p.user_id
 WHERE s.account_id = p.account_id;

-- ------------------------------------------------------------
-- Meta rate card
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS meta_rates (
  dial_prefix TEXT NOT NULL CHECK (dial_prefix ~ '^[0-9]{1,4}$'),
  country     TEXT NOT NULL,
  category    TEXT NOT NULL CHECK (category IN ('marketing', 'utility', 'authentication')),
  rate_inr    NUMERIC(10,4) NOT NULL CHECK (rate_inr >= 0),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (dial_prefix, category)
);
ALTER TABLE meta_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS meta_rates_read ON meta_rates;
CREATE POLICY meta_rates_read ON meta_rates FOR SELECT TO authenticated USING (TRUE);

-- India, per delivered message, before GST (Meta, Dec 2026).
INSERT INTO meta_rates (dial_prefix, country, category, rate_inr) VALUES
  ('91', 'India', 'marketing', 0.8631),
  ('91', 'India', 'utility', 0.1150),
  ('91', 'India', 'authentication', 0.1150)
ON CONFLICT (dial_prefix, category) DO NOTHING;

-- A delivered template is charged once, whatever Meta resends.
CREATE UNIQUE INDEX IF NOT EXISTS wallet_ledger_message_fee_once
  ON wallet_ledger (account_id, ref)
  WHERE kind = 'message' AND entry = 'usage';

-- ------------------------------------------------------------
-- Monthly AI credits
-- ------------------------------------------------------------
ALTER TABLE wallets
  ADD COLUMN IF NOT EXISTS plan_balance      BIGINT NOT NULL DEFAULT 0 CHECK (plan_balance >= 0),
  ADD COLUMN IF NOT EXISTS plan_allowance    BIGINT NOT NULL DEFAULT 0 CHECK (plan_allowance >= 0),
  ADD COLUMN IF NOT EXISTS plan_period_start TIMESTAMPTZ;

-- The old "AI replies a month" limit becomes "AI credits a month".
UPDATE plans SET limits = (limits - 'ai_replies_per_month')
  || jsonb_build_object('ai_credits_per_month',
       CASE id WHEN 'starter' THEN 100 WHEN 'growth' THEN 500 WHEN 'pro' THEN 2000 ELSE 0 END)
 WHERE limits ? 'ai_replies_per_month' AND NOT limits ? 'ai_credits_per_month';
UPDATE subscriptions SET limit_overrides = (limit_overrides - 'ai_replies_per_month')
 WHERE limit_overrides ? 'ai_replies_per_month';

-- Credits a month for the workspace's plan, in tokens. Zero when the
-- subscription is suspended or cancelled.
CREATE OR REPLACE FUNCTION ai_plan_allowance_tokens(p_account_id UUID)
RETURNS BIGINT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT COALESCE(
             NULLIF(s.limit_overrides->>'ai_credits_per_month', '')::BIGINT,
             NULLIF(p.limits->>'ai_credits_per_month', '')::BIGINT,
             0)
           * (SELECT ai_tokens_per_credit FROM platform_settings WHERE id = 1)
      FROM subscriptions s
      JOIN plans p ON p.id = s.plan_id
     WHERE s.account_id = p_account_id
       AND s.status IN ('trialing', 'active', 'past_due')
  ), 0)
$$;

-- Starts a new month of plan credits when due, and follows plan
-- changes during the month.
CREATE OR REPLACE FUNCTION ai_wallet_refresh(p_account_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_allow BIGINT := ai_plan_allowance_tokens(p_account_id);
  w wallets%ROWTYPE;
BEGIN
  INSERT INTO wallets (account_id, kind) VALUES (p_account_id, 'ai')
  ON CONFLICT (account_id, kind) DO NOTHING;
  SELECT * INTO w FROM wallets
   WHERE account_id = p_account_id AND kind = 'ai' FOR UPDATE;

  IF w.plan_period_start IS NULL OR w.plan_period_start + INTERVAL '1 month' <= NOW() THEN
    UPDATE wallets SET plan_allowance = v_allow, plan_balance = v_allow,
           plan_period_start = NOW(),
           updated_at = NOW()
     WHERE account_id = p_account_id AND kind = 'ai';
  ELSIF w.plan_allowance <> v_allow THEN
    UPDATE wallets SET plan_allowance = v_allow,
           plan_balance = GREATEST(w.plan_balance + (v_allow - w.plan_allowance), 0),
           updated_at = NOW()
     WHERE account_id = p_account_id AND kind = 'ai';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ai_wallet_available(p_account_id UUID)
RETURNS TABLE (balance BIGINT, plan_balance BIGINT, plan_allowance BIGINT, plan_period_start TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ai_wallet_refresh(p_account_id);
  RETURN QUERY
    SELECT w.balance, w.plan_balance, w.plan_allowance, w.plan_period_start
      FROM wallets w WHERE w.account_id = p_account_id AND w.kind = 'ai';
END $$;

-- ------------------------------------------------------------
-- wallet_apply: AI usage now spends plan credits first
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION wallet_apply(
  p_account_id UUID,
  p_kind       TEXT,
  p_entry      TEXT,
  p_amount     BIGINT,
  p_paid_paise BIGINT DEFAULT NULL,
  p_ref        TEXT DEFAULT NULL,
  p_details    JSONB DEFAULT '{}'::jsonb,
  p_actor      UUID DEFAULT NULL
) RETURNS TABLE (
  balance     BIGINT,
  cycle_base  BIGINT,
  alert_level SMALLINT,
  charged     BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w          wallets%ROWTYPE;
  v_plan     BIGINT := 0;   -- tokens taken from this month's plan credits
  v_rest     BIGINT;        -- what is left for the top-up balance
  v_main     BIGINT;        -- actually taken from / added to balance
  v_balance  BIGINT;
  v_base     BIGINT;
  v_level    SMALLINT;
  v_touches  BOOLEAN;       -- does this change move the top-up balance?
  v_label    TEXT;
BEGIN
  IF p_kind NOT IN ('message', 'ai') THEN
    RAISE EXCEPTION 'unknown wallet %', p_kind;
  END IF;
  IF p_entry = 'usage' AND p_amount > 0 THEN
    RAISE EXCEPTION 'usage must be negative';
  END IF;
  IF p_entry = 'topup' AND p_amount <= 0 THEN
    RAISE EXCEPTION 'top-up must be positive';
  END IF;

  IF p_kind = 'ai' THEN
    PERFORM ai_wallet_refresh(p_account_id);
  ELSE
    INSERT INTO wallets (account_id, kind) VALUES (p_account_id, p_kind)
    ON CONFLICT (account_id, kind) DO NOTHING;
  END IF;

  SELECT * INTO w FROM wallets
   WHERE account_id = p_account_id AND kind = p_kind
   FOR UPDATE;

  IF p_kind = 'ai' AND p_entry = 'usage' THEN
    v_plan := LEAST(-p_amount, w.plan_balance);
  END IF;
  v_rest := p_amount + v_plan;

  -- Never below zero: the last call is charged only what was left.
  IF v_rest < 0 THEN
    v_main := GREATEST(v_rest, -w.balance);
  ELSE
    v_main := v_rest;
  END IF;
  v_balance := w.balance + v_main;
  v_touches := p_entry <> 'usage' OR v_rest < 0;

  IF p_entry = 'topup' THEN
    v_base := v_balance;
  ELSE
    v_base := GREATEST(w.cycle_base, v_balance);
  END IF;
  v_level := wallet_level(v_balance, v_base);

  UPDATE wallets SET
    balance       = v_balance,
    plan_balance  = w.plan_balance - v_plan,
    cycle_base    = v_base,
    alert_level   = CASE
                      WHEN NOT v_touches THEN w.alert_level
                      WHEN p_entry = 'topup' OR v_level < w.alert_level THEN v_level
                      ELSE GREATEST(w.alert_level, v_level) END,
    last_topup_at = CASE WHEN p_entry = 'topup' THEN NOW() ELSE w.last_topup_at END,
    updated_at    = NOW()
  WHERE account_id = p_account_id AND kind = p_kind;

  INSERT INTO wallet_ledger
    (account_id, kind, entry, amount, charged, balance_after, paid_paise, ref, details, created_by)
  VALUES
    (p_account_id, p_kind, p_entry, p_amount, v_main - v_plan, v_balance, p_paid_paise, p_ref,
     COALESCE(p_details, '{}'::jsonb)
       || CASE WHEN v_plan > 0 THEN jsonb_build_object('plan_tokens', v_plan) ELSE '{}'::jsonb END,
     p_actor);

  v_label := CASE WHEN p_kind = 'ai' THEN 'AI wallet' ELSE 'Message wallet' END;

  -- Alerts at 90% and empty, once per recharge cycle.
  IF v_touches AND v_level >= 90 AND v_level > w.alert_level AND p_entry <> 'topup' THEN
    INSERT INTO notifications (account_id, user_id, type, title, body)
    SELECT p_account_id, pr.user_id, 'wallet_low',
      CASE WHEN v_level = 100 THEN v_label || ' is empty' ELSE v_label || ' is 90% used' END,
      CASE WHEN v_level = 100
        THEN CASE WHEN p_kind = 'ai'
          THEN 'Metawox AI replies have stopped. Recharge to turn them back on.'
          ELSE 'Template messages have stopped. Recharge to send again.' END
        ELSE 'Recharge now so it does not stop. Minimum recharge is Rs 500.' END
    FROM profiles pr
    WHERE pr.account_id = p_account_id AND pr.account_role IN ('owner', 'admin');
  END IF;

  -- This month's plan credits just ran out and there is no top-up.
  IF p_kind = 'ai' AND v_plan > 0 AND w.plan_balance - v_plan = 0 AND NOT v_touches AND v_balance = 0 THEN
    INSERT INTO notifications (account_id, user_id, type, title, body)
    SELECT p_account_id, pr.user_id, 'wallet_low',
      'Monthly AI credits used up',
      'Your plan''s AI credits for this month are used. Recharge the AI wallet to keep Metawox AI running.'
    FROM profiles pr
    WHERE pr.account_id = p_account_id AND pr.account_role IN ('owner', 'admin');
  END IF;

  RETURN QUERY
    SELECT v_balance, v_base,
           (SELECT wl.alert_level FROM wallets wl
             WHERE wl.account_id = p_account_id AND wl.kind = p_kind),
           v_main - v_plan;
END $$;

REVOKE ALL ON FUNCTION wallet_apply(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, JSONB, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION wallet_apply(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, JSONB, UUID)
  TO service_role;

REVOKE ALL ON FUNCTION ai_plan_allowance_tokens(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ai_wallet_refresh(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ai_wallet_available(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ai_plan_allowance_tokens(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION ai_wallet_refresh(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION ai_wallet_available(UUID) TO service_role;
