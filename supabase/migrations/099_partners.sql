-- 099: Partner and reseller hub (roadmap #37)
--
--   * partners: a workspace the Metawox team has made a partner (an
--     agency or reseller). Set from the admin panel only.
--   * partner_clients: which client workspaces a partner manages. A
--     client has at most one partner. 'created' links come from the
--     partner setting up a new workspace; 'linked' links start as a
--     request the client's owner must approve.
--   * partner_requests: every "manage an existing workspace" request a
--     partner sends, by email, whether or not that email owns a
--     workspace, so the hub never reveals who uses Metawox.
--   * partner_client_stats(): one row per approved client for the hub.
--   * partner_transfer(): move wallet credit from the partner's own
--     wallet to a client's, both sides in one transaction.
--
-- Partners never become members of client workspaces (each person has
-- one workspace) and never see clients' chats or contacts: the hub
-- shows counts, wallets and plan only. All writes go through the
-- server (service role), which checks the caller first.

-- ------------------------------------------------------------
-- Partners
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS partners (
  account_id     UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  display_name   TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  contact_email  TEXT CHECK (contact_email IS NULL OR char_length(contact_email) <= 200),
  contact_phone  TEXT CHECK (contact_phone IS NULL OR char_length(contact_phone) <= 30),
  -- Discount off Metawox list prices that the partner pays for its clients.
  discount_pct   INTEGER NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 90),
  max_clients    INTEGER NOT NULL DEFAULT 25 CHECK (max_clients BETWEEN 1 AND 1000),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE partners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS partners_member_read ON partners;
CREATE POLICY partners_member_read ON partners
  FOR SELECT USING (is_account_member(account_id));

DROP TRIGGER IF EXISTS set_updated_at ON partners;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON partners
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ------------------------------------------------------------
-- Client links
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS partner_clients (
  client_account_id  UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  partner_account_id UUID NOT NULL REFERENCES partners(account_id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active')),
  origin             TEXT NOT NULL CHECK (origin IN ('created', 'linked')),
  -- What the partner charges this client each month (their own books).
  monthly_price_inr  INTEGER CHECK (monthly_price_inr IS NULL OR monthly_price_inr BETWEEN 0 AND 10000000),
  notes              TEXT CHECK (notes IS NULL OR char_length(notes) <= 500),
  created_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at        TIMESTAMPTZ,
  accepted_by        UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK (client_account_id <> partner_account_id)
);

CREATE INDEX IF NOT EXISTS idx_partner_clients_partner
  ON partner_clients(partner_account_id, status);

ALTER TABLE partner_clients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS partner_clients_read ON partner_clients;
CREATE POLICY partner_clients_read ON partner_clients
  FOR SELECT USING (
    is_account_member(partner_account_id, 'admin')
    OR is_account_member(client_account_id, 'admin')
  );

CREATE TABLE IF NOT EXISTS partner_requests (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_account_id UUID NOT NULL REFERENCES partners(account_id) ON DELETE CASCADE,
  email              TEXT NOT NULL CHECK (char_length(email) <= 254),
  created_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (partner_account_id, email)
);
ALTER TABLE partner_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS partner_requests_read ON partner_requests;
CREATE POLICY partner_requests_read ON partner_requests
  FOR SELECT USING (is_account_member(partner_account_id, 'admin'));

-- A partner cannot itself be another partner's client, and a client
-- cannot be made a partner while it is managed.
CREATE OR REPLACE FUNCTION partner_clients_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM partners WHERE account_id = NEW.client_account_id) THEN
    RAISE EXCEPTION 'A partner workspace cannot be a client' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_partner_clients_guard ON partner_clients;
CREATE TRIGGER trg_partner_clients_guard
  BEFORE INSERT OR UPDATE OF client_account_id ON partner_clients
  FOR EACH ROW EXECUTE FUNCTION partner_clients_guard();

CREATE OR REPLACE FUNCTION partners_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM partner_clients WHERE client_account_id = NEW.account_id) THEN
    RAISE EXCEPTION 'This workspace is a partner''s client; remove that link first' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_partners_guard ON partners;
CREATE TRIGGER trg_partners_guard
  BEFORE INSERT ON partners
  FOR EACH ROW EXECUTE FUNCTION partners_guard();

-- ------------------------------------------------------------
-- Notifications: a partner asked to manage this workspace
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request'));

-- ------------------------------------------------------------
-- Hub data: one row per client of a partner
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION partner_client_stats(p_partner UUID)
RETURNS TABLE (
  account_id         UUID,
  name               TEXT,
  status             TEXT,
  origin             TEXT,
  monthly_price_inr  INTEGER,
  notes              TEXT,
  linked_at          TIMESTAMPTZ,
  accepted_at        TIMESTAMPTZ,
  owner_name         TEXT,
  owner_email        TEXT,
  owner_signed_in    BOOLEAN,
  plan_id            TEXT,
  sub_status         TEXT,
  trial_ends_at      TIMESTAMPTZ,
  member_count       BIGINT,
  contact_count      BIGINT,
  messages_sent_30d  BIGINT,
  last_inbound_at    TIMESTAMPTZ,
  wa_connected       BOOLEAN,
  message_balance    BIGINT,
  ai_balance         BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    a.id,
    a.name,
    pc.status,
    pc.origin,
    pc.monthly_price_inr,
    pc.notes,
    pc.created_at,
    pc.accepted_at,
    op.full_name,
    op.email,
    (SELECT u.last_sign_in_at IS NOT NULL FROM auth.users u WHERE u.id = a.owner_user_id),
    s.plan_id,
    s.status,
    s.trial_ends_at,
    (SELECT COUNT(*) FROM profiles p WHERE p.account_id = a.id),
    (SELECT COUNT(*) FROM contacts c WHERE c.account_id = a.id),
    (SELECT COUNT(*) FROM messages m JOIN conversations cv ON cv.id = m.conversation_id
       WHERE cv.account_id = a.id AND m.sender_type <> 'customer'
         AND m.created_at > NOW() - INTERVAL '30 days'),
    (SELECT MAX(m.created_at) FROM messages m JOIN conversations cv ON cv.id = m.conversation_id
       WHERE cv.account_id = a.id AND m.sender_type = 'customer'),
    coalesce(wc.status = 'connected', FALSE),
    (SELECT w.balance FROM wallets w WHERE w.account_id = a.id AND w.kind = 'message'),
    (SELECT w.balance FROM wallets w WHERE w.account_id = a.id AND w.kind = 'ai')
  FROM partner_clients pc
  JOIN accounts a ON a.id = pc.client_account_id
  LEFT JOIN profiles op ON op.user_id = a.owner_user_id
  LEFT JOIN subscriptions s ON s.account_id = a.id
  LEFT JOIN whatsapp_config wc ON wc.account_id = a.id
  WHERE pc.partner_account_id = p_partner AND pc.status = 'active'
  ORDER BY a.name;
$$;
REVOKE ALL ON FUNCTION partner_client_stats(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION partner_client_stats(UUID) TO service_role;

-- ------------------------------------------------------------
-- Move wallet credit from a partner to one of its clients
-- ------------------------------------------------------------
-- p_amount is in wallet units (message: 1/10000 rupee, ai: tokens).
-- Only the partner's own top-up balance can be moved, never its plan
-- credits. Both ledgers get a line that names the other side.
CREATE OR REPLACE FUNCTION partner_transfer(
  p_partner UUID,
  p_client  UUID,
  p_kind    TEXT,
  p_amount  BIGINT,
  p_actor   UUID,
  p_note    TEXT DEFAULT NULL
) RETURNS TABLE (partner_balance BIGINT, client_balance BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_available BIGINT;
  v_partner   RECORD;
  v_client    RECORD;
  v_note      TEXT := NULLIF(left(coalesce(p_note, ''), 300), '');
BEGIN
  IF p_kind NOT IN ('message', 'ai') THEN
    RAISE EXCEPTION 'unknown wallet %', p_kind USING ERRCODE = '22023';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount must be positive' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM partners WHERE account_id = p_partner AND status = 'active') THEN
    RAISE EXCEPTION 'partner is not active' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM partner_clients
     WHERE client_account_id = p_client AND partner_account_id = p_partner AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'not your client' USING ERRCODE = '42501';
  END IF;

  INSERT INTO wallets (account_id, kind) VALUES (p_partner, p_kind)
  ON CONFLICT (account_id, kind) DO NOTHING;
  SELECT balance INTO v_available FROM wallets
   WHERE account_id = p_partner AND kind = p_kind
   FOR UPDATE;
  IF v_available < p_amount THEN
    RAISE EXCEPTION 'insufficient balance' USING ERRCODE = 'P0001', HINT = 'insufficient_balance';
  END IF;

  SELECT * INTO v_partner FROM wallet_apply(
    p_partner, p_kind, 'adjustment', -p_amount, NULL,
    'partner-transfer:' || p_client,
    jsonb_build_object('to_account', p_client, 'note', v_note, 'reason', 'partner_transfer'),
    p_actor);
  SELECT * INTO v_client FROM wallet_apply(
    p_client, p_kind, 'topup', p_amount, NULL,
    'partner:' || p_partner,
    jsonb_build_object('from_account', p_partner, 'note', v_note, 'reason', 'partner_transfer'),
    p_actor);

  partner_balance := v_partner.balance;
  client_balance := v_client.balance;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION partner_transfer(UUID, UUID, TEXT, BIGINT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION partner_transfer(UUID, UUID, TEXT, BIGINT, UUID, TEXT) TO service_role;

-- ------------------------------------------------------------
-- Joining a team: a partner workspace, or a client of one, counts as
-- having data and is never deleted (same as 090, plus the two checks).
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
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id AND NOT from_starter_pack
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id AND NOT from_starter_pack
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
    UNION ALL SELECT 1 FROM wa_links WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM companies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM wa_forms WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM inbound_hooks WHERE account_id = v_old_account_id
    -- Partners (099): a partner workspace, or one a partner manages, is
    -- never deleted here.
    UNION ALL SELECT 1 FROM partners WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM partner_clients WHERE client_account_id = v_old_account_id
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

-- Check after running:
--   SELECT count(*) FROM pg_tables WHERE tablename IN ('partners', 'partner_clients', 'partner_requests'); -- 3
--   SELECT count(*) FROM pg_proc WHERE proname IN ('partner_client_stats', 'partner_transfer');  -- 2
