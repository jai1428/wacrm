-- ============================================================
-- 070: Platform admin panel (metawox.com/admin)
--
-- Adds the tables the Growwlisting team uses to run Metawox as a
-- business: platform admins, plans and limits, per-workspace
-- subscriptions, payments, internal notes, an append-only audit log,
-- platform settings and announcements.
--
-- Access model
--   * The admin panel reads and writes these tables server-side with
--     the service role, after checking the caller is a platform admin
--     signed in with 2-step verification (AAL2). No admin data is
--     exposed to the browser through RLS.
--   * Customers can read their own workspace's subscription and
--     payments (for a future billing page) and active announcements.
--   * The audit log cannot be updated or deleted, even by the service
--     role.
-- ============================================================

-- ------------------------------------------------------------
-- Platform admins
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_admins (
  user_id     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('super_admin', 'support', 'finance')),
  invited_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_admins_self_read ON platform_admins;
CREATE POLICY platform_admins_self_read ON platform_admins
  FOR SELECT USING (auth.uid() = user_id);

-- ------------------------------------------------------------
-- Plans and limits (null limit = unlimited)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS plans (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  sort               INT  NOT NULL DEFAULT 0,
  is_recommended     BOOLEAN NOT NULL DEFAULT FALSE,
  monthly_price_inr  INT CHECK (monthly_price_inr IS NULL OR monthly_price_inr >= 0),
  limits             JSONB NOT NULL DEFAULT '{}'::jsonb,
  features           JSONB NOT NULL DEFAULT '{}'::jsonb,
  razorpay_plan_id   TEXT,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS plans_public_read ON plans;
CREATE POLICY plans_public_read ON plans FOR SELECT USING (TRUE);

INSERT INTO plans (id, name, sort, is_recommended, limits, features) VALUES
  ('starter', 'Starter', 1, FALSE,
    '{"seats":2,"contacts":10000,"broadcast_messages_per_month":10000,"automations":5,"flows":0,"ai_replies_per_month":0}',
    '{"pipelines":false,"api_access":false,"priority_support":false}'),
  ('growth', 'Growth', 2, TRUE,
    '{"seats":5,"contacts":50000,"broadcast_messages_per_month":50000,"automations":25,"flows":10,"ai_replies_per_month":5000}',
    '{"pipelines":true,"api_access":false,"priority_support":false}'),
  ('pro', 'Pro', 3, FALSE,
    '{"seats":15,"contacts":null,"broadcast_messages_per_month":200000,"automations":null,"flows":null,"ai_replies_per_month":25000}',
    '{"pipelines":true,"api_access":true,"priority_support":true}')
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------
-- Platform settings (single row)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_settings (
  id                  INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  show_prices         BOOLEAN NOT NULL DEFAULT FALSE,
  trial_days          INT NOT NULL DEFAULT 14 CHECK (trial_days BETWEEN 0 AND 90),
  trial_plan_id       TEXT NOT NULL DEFAULT 'growth' REFERENCES plans(id),
  yearly_months_free  INT NOT NULL DEFAULT 2 CHECK (yearly_months_free BETWEEN 0 AND 6),
  signups_open        BOOLEAN NOT NULL DEFAULT TRUE,
  maintenance_mode    BOOLEAN NOT NULL DEFAULT FALSE,
  invoice_legal_name  TEXT NOT NULL DEFAULT 'Growwlisting',
  invoice_gstin       TEXT,
  invoice_address     TEXT,
  invoice_prefix      TEXT NOT NULL DEFAULT 'MW',
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------
-- Subscriptions: one per workspace
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscriptions (
  account_id                UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  plan_id                   TEXT NOT NULL REFERENCES plans(id),
  status                    TEXT NOT NULL DEFAULT 'trialing'
                              CHECK (status IN ('trialing', 'active', 'past_due', 'suspended', 'cancelled')),
  trial_ends_at             TIMESTAMPTZ,
  current_period_end        TIMESTAMPTZ,
  cancel_at_period_end      BOOLEAN NOT NULL DEFAULT FALSE,
  grace_ends_at             TIMESTAMPTZ,
  discount_pct              INT NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
  limit_overrides           JSONB NOT NULL DEFAULT '{}'::jsonb,
  suspended_reason          TEXT,
  razorpay_customer_id      TEXT,
  razorpay_subscription_id  TEXT UNIQUE,
  status_changed_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscriptions_member_read ON subscriptions;
CREATE POLICY subscriptions_member_read ON subscriptions
  FOR SELECT USING (is_account_member(account_id));

-- Every existing workspace starts on a trial of the trial plan.
INSERT INTO subscriptions (account_id, plan_id, status, trial_ends_at)
SELECT a.id, s.trial_plan_id, 'trialing', a.created_at + make_interval(days => s.trial_days)
FROM accounts a CROSS JOIN platform_settings s
ON CONFLICT (account_id) DO NOTHING;

-- New workspaces get a trial automatically.
CREATE OR REPLACE FUNCTION create_trial_subscription()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s platform_settings%ROWTYPE;
BEGIN
  SELECT * INTO s FROM platform_settings WHERE id = 1;
  INSERT INTO subscriptions (account_id, plan_id, status, trial_ends_at)
  VALUES (
    NEW.id,
    COALESCE(s.trial_plan_id, 'growth'),
    'trialing',
    NOW() + make_interval(days => COALESCE(s.trial_days, 14))
  )
  ON CONFLICT (account_id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_accounts_trial_subscription ON accounts;
CREATE TRIGGER trg_accounts_trial_subscription
  AFTER INSERT ON accounts
  FOR EACH ROW EXECUTE FUNCTION create_trial_subscription();

-- ------------------------------------------------------------
-- Payments (written by the Razorpay webhook)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  razorpay_payment_id  TEXT UNIQUE,
  razorpay_invoice_id  TEXT,
  invoice_number       TEXT UNIQUE,
  amount_paise         INT NOT NULL CHECK (amount_paise >= 0),
  currency             TEXT NOT NULL DEFAULT 'INR',
  status               TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  method               TEXT,
  failure_reason       TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payments_account ON payments(account_id, created_at DESC);
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payments_member_read ON payments;
CREATE POLICY payments_member_read ON payments
  FOR SELECT USING (is_account_member(account_id, 'admin'));

-- ------------------------------------------------------------
-- Internal notes about a workspace (admin team only)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_notes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  author_id    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  author_name  TEXT NOT NULL,
  body         TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_notes_account ON admin_notes(account_id, created_at DESC);
ALTER TABLE admin_notes ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------
-- Audit log: append only
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id                 BIGSERIAL PRIMARY KEY,
  actor_id           UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name         TEXT NOT NULL,
  action             TEXT NOT NULL,
  target_account_id  UUID REFERENCES accounts(id) ON DELETE SET NULL,
  details            JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log(created_at DESC);
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION admin_audit_log_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  -- Allow the FK's ON DELETE SET NULL to clear references, nothing else.
  IF TG_OP = 'UPDATE'
     AND NEW.id = OLD.id
     AND NEW.action = OLD.action
     AND NEW.actor_name = OLD.actor_name
     AND NEW.details = OLD.details
     AND NEW.created_at = OLD.created_at
     AND (NEW.actor_id IS NULL OR NEW.actor_id = OLD.actor_id)
     AND (NEW.target_account_id IS NULL OR NEW.target_account_id = OLD.target_account_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'admin_audit_log is append-only';
END;
$$;
DROP TRIGGER IF EXISTS trg_admin_audit_log_immutable ON admin_audit_log;
CREATE TRIGGER trg_admin_audit_log_immutable
  BEFORE UPDATE OR DELETE ON admin_audit_log
  FOR EACH ROW EXECUTE FUNCTION admin_audit_log_immutable();

-- ------------------------------------------------------------
-- Announcements shown inside the customer app
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS announcements (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title            TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body             TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  audience         TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'paying', 'trial')),
  starts_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at          TIMESTAMPTZ,
  created_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name  TEXT NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS announcements_active_read ON announcements;
CREATE POLICY announcements_active_read ON announcements
  FOR SELECT TO authenticated
  USING (starts_at <= NOW() AND (ends_at IS NULL OR ends_at > NOW()));

-- ------------------------------------------------------------
-- One row per workspace with the numbers the admin panel lists.
-- Service role only.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_workspace_stats()
RETURNS TABLE (
  account_id          UUID,
  name                TEXT,
  created_at          TIMESTAMPTZ,
  owner_user_id       UUID,
  owner_name          TEXT,
  owner_email         TEXT,
  member_count        BIGINT,
  contact_count       BIGINT,
  messages_sent_30d   BIGINT,
  last_inbound_at     TIMESTAMPTZ,
  wa_status           TEXT,
  wa_phone_number_id  TEXT,
  wa_registered_at    TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    a.id,
    a.name,
    a.created_at,
    a.owner_user_id,
    op.full_name,
    op.email,
    (SELECT COUNT(*) FROM profiles p WHERE p.account_id = a.id),
    (SELECT COUNT(*) FROM contacts c WHERE c.account_id = a.id),
    (SELECT COUNT(*) FROM messages m JOIN conversations cv ON cv.id = m.conversation_id
       WHERE cv.account_id = a.id AND m.sender_type <> 'customer'
         AND m.created_at > NOW() - INTERVAL '30 days'),
    (SELECT MAX(m.created_at) FROM messages m JOIN conversations cv ON cv.id = m.conversation_id
       WHERE cv.account_id = a.id AND m.sender_type = 'customer'),
    wc.status,
    wc.phone_number_id,
    wc.registered_at
  FROM accounts a
  LEFT JOIN profiles op ON op.user_id = a.owner_user_id
  LEFT JOIN whatsapp_config wc ON wc.account_id = a.id;
$$;
REVOKE ALL ON FUNCTION admin_workspace_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_workspace_stats() TO service_role;
