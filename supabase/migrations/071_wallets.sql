-- ============================================================
-- 071: Prepaid wallets (message wallet, AI wallet)
--
-- Every workspace has two separate prepaid wallets:
--   * message  - pays the Metawox platform fee on template messages.
--                Balance is kept in paise.
--   * ai       - pays for Metawox AI. Balance is kept in tokens;
--                1 credit = platform_settings.ai_tokens_per_credit
--                tokens (1,000 by default). Each AI call is charged
--                its real token count: input + output tokens, as the
--                AI provider reports them.
--
-- The wallets never share money. Every change goes through
-- wallet_apply(), which locks the wallet row, writes one ledger line
-- and recalculates the usage level since the last recharge:
--   70% used -> yellow, 80% -> orange, 90% -> amber, 100% -> red
--   (stopped). Reaching 90% and 100% sends an in-app notification to
--   the workspace owner and admins, once per recharge cycle.
--
-- Access: members can read their wallets, admins+ can read the
-- ledger. All writes are server-side through the service role.
-- ============================================================

-- ------------------------------------------------------------
-- Settings
-- ------------------------------------------------------------
ALTER TABLE platform_settings
  ADD COLUMN IF NOT EXISTS ai_tokens_per_credit  INTEGER NOT NULL DEFAULT 1000
    CHECK (ai_tokens_per_credit > 0),
  -- Price of one AI credit in paise. NULL until the price is decided;
  -- online recharge of the AI wallet stays off while it is NULL.
  ADD COLUMN IF NOT EXISTS ai_credit_price_paise INTEGER
    CHECK (ai_credit_price_paise IS NULL OR ai_credit_price_paise > 0),
  ADD COLUMN IF NOT EXISTS wallet_min_topup_inr  INTEGER NOT NULL DEFAULT 500
    CHECK (wallet_min_topup_inr > 0),
  ADD COLUMN IF NOT EXISTS message_fee_pct       NUMERIC(5,2) NOT NULL DEFAULT 10
    CHECK (message_fee_pct >= 0 AND message_fee_pct <= 100);

-- ------------------------------------------------------------
-- Wallets
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS wallets (
  account_id   UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('message', 'ai')),
  -- message: paise. ai: tokens.
  balance      BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  -- Balance right after the last recharge. Usage % = (cycle_base -
  -- balance) / cycle_base.
  cycle_base   BIGINT NOT NULL DEFAULT 0 CHECK (cycle_base >= 0),
  -- 0, 70, 80, 90 or 100: the highest level reached this cycle.
  alert_level  SMALLINT NOT NULL DEFAULT 0
    CHECK (alert_level IN (0, 70, 80, 90, 100)),
  last_topup_at TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, kind)
);
ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wallets_member_read ON wallets;
CREATE POLICY wallets_member_read ON wallets
  FOR SELECT USING (is_account_member(account_id));

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('message', 'ai')),
  entry         TEXT NOT NULL CHECK (entry IN ('topup', 'usage', 'adjustment', 'refund')),
  -- Signed change requested (paise or tokens). For usage this is the
  -- full amount used; `charged` is what was actually taken.
  amount        BIGINT NOT NULL,
  charged       BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  -- Money received for a top-up, in paise.
  paid_paise    BIGINT,
  ref           TEXT,
  details       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_account_created
  ON wallet_ledger(account_id, kind, created_at DESC);
ALTER TABLE wallet_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wallet_ledger_admin_read ON wallet_ledger;
CREATE POLICY wallet_ledger_admin_read ON wallet_ledger
  FOR SELECT USING (is_account_member(account_id, 'admin'));

-- Ledger lines are never edited or removed.
CREATE OR REPLACE FUNCTION wallet_ledger_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Allowed only when the whole workspace is deleted (cascade).
    IF EXISTS (SELECT 1 FROM accounts WHERE id = OLD.account_id) THEN
      RAISE EXCEPTION 'wallet_ledger is append-only';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.created_by IS NULL AND OLD.created_by IS NOT NULL
     AND NEW.id = OLD.id AND NEW.amount = OLD.amount
     AND NEW.charged = OLD.charged AND NEW.balance_after = OLD.balance_after THEN
    RETURN NEW; -- ON DELETE SET NULL of a removed user
  END IF;
  RAISE EXCEPTION 'wallet_ledger is append-only';
END $$;
DROP TRIGGER IF EXISTS wallet_ledger_immutable ON wallet_ledger;
CREATE TRIGGER wallet_ledger_immutable
  BEFORE UPDATE OR DELETE ON wallet_ledger
  FOR EACH ROW EXECUTE FUNCTION wallet_ledger_immutable();

-- In-app alert type for wallets.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low'));

-- ------------------------------------------------------------
-- Level helper
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION wallet_level(p_balance BIGINT, p_base BIGINT)
RETURNS SMALLINT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_balance <= 0 THEN 100
    WHEN p_base <= 0 THEN 0
    WHEN (p_base - p_balance) * 100 >= p_base * 90 THEN 90
    WHEN (p_base - p_balance) * 100 >= p_base * 80 THEN 80
    WHEN (p_base - p_balance) * 100 >= p_base * 70 THEN 70
    ELSE 0
  END::SMALLINT
$$;

-- ------------------------------------------------------------
-- The only way money moves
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
  v_charged  BIGINT;
  v_balance  BIGINT;
  v_base     BIGINT;
  v_level    SMALLINT;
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

  INSERT INTO wallets (account_id, kind) VALUES (p_account_id, p_kind)
  ON CONFLICT (account_id, kind) DO NOTHING;

  SELECT * INTO w FROM wallets
   WHERE account_id = p_account_id AND kind = p_kind
   FOR UPDATE;

  -- Never go below zero. If the last AI reply used more than what was
  -- left, the customer is charged only what was left.
  IF p_amount < 0 THEN
    v_charged := GREATEST(p_amount, -w.balance);
  ELSE
    v_charged := p_amount;
  END IF;
  v_balance := w.balance + v_charged;

  IF p_entry = 'topup' THEN
    v_base := v_balance;           -- a recharge starts a new cycle
  ELSE
    v_base := GREATEST(w.cycle_base, v_balance);
  END IF;
  v_level := wallet_level(v_balance, v_base);

  UPDATE wallets SET
    balance       = v_balance,
    cycle_base    = v_base,
    alert_level   = CASE WHEN p_entry = 'topup' OR v_level < w.alert_level
                         THEN v_level ELSE GREATEST(w.alert_level, v_level) END,
    last_topup_at = CASE WHEN p_entry = 'topup' THEN NOW() ELSE w.last_topup_at END,
    updated_at    = NOW()
  WHERE account_id = p_account_id AND kind = p_kind;

  INSERT INTO wallet_ledger
    (account_id, kind, entry, amount, charged, balance_after, paid_paise, ref, details, created_by)
  VALUES
    (p_account_id, p_kind, p_entry, p_amount, v_charged, v_balance, p_paid_paise, p_ref,
     COALESCE(p_details, '{}'::jsonb), p_actor);

  -- Alert owner and admins when this change crosses 90% or 100%.
  IF v_level >= 90 AND v_level > w.alert_level AND p_entry <> 'topup' THEN
    v_label := CASE WHEN p_kind = 'ai' THEN 'AI wallet' ELSE 'Message wallet' END;
    INSERT INTO notifications (account_id, user_id, type, title, body)
    SELECT p_account_id, pr.user_id, 'wallet_low',
      CASE WHEN v_level = 100
        THEN v_label || ' is empty'
        ELSE v_label || ' is 90% used' END,
      CASE WHEN v_level = 100
        THEN CASE WHEN p_kind = 'ai'
          THEN 'Metawox AI replies have stopped. Recharge to turn them back on.'
          ELSE 'Template messages have stopped. Recharge to send again.' END
        ELSE 'Recharge now so it does not stop. Minimum recharge is Rs 500.' END
    FROM profiles pr
    WHERE pr.account_id = p_account_id
      AND pr.account_role IN ('owner', 'admin');
  END IF;

  RETURN QUERY
    SELECT v_balance, v_base,
           (SELECT wl.alert_level FROM wallets wl
             WHERE wl.account_id = p_account_id AND wl.kind = p_kind),
           v_charged;
END $$;

REVOKE ALL ON FUNCTION wallet_apply(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, JSONB, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION wallet_apply(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, JSONB, UUID)
  TO service_role;

-- ------------------------------------------------------------
-- Metawox AI as an AI option (runs on the platform's key and is paid
-- from the AI wallet). No customer key is stored for it.
-- ------------------------------------------------------------
ALTER TABLE ai_configs DROP CONSTRAINT IF EXISTS ai_configs_provider_check;
ALTER TABLE ai_configs ADD CONSTRAINT ai_configs_provider_check
  CHECK (provider IN ('openai', 'anthropic', 'openai_compatible', 'metawox'));

ALTER TABLE ai_usage_log
  ADD COLUMN IF NOT EXISTS billed_to_wallet BOOLEAN NOT NULL DEFAULT FALSE;

-- Every existing workspace starts with both wallets at zero.
INSERT INTO wallets (account_id, kind)
SELECT a.id, k.kind FROM accounts a CROSS JOIN (VALUES ('message'), ('ai')) AS k(kind)
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------
-- Joining another workspace must never delete an old workspace that
-- has billing history (payments, team notes, wallet money). Same
-- function as 047 with those three checks added. Subscriptions and
-- wallet rows are created automatically for every workspace, so they
-- alone do not count as data.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    -- Billing records: a workspace that has paid, been noted by the
    -- Metawox team, or ever moved wallet money is never deleted here.
    UNION ALL SELECT 1 FROM payments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM admin_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM wallet_ledger WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
