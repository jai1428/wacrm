-- 104: Facebook Messenger channel, part 1 (omnichannel)
--
-- Messenger chats with a Facebook Page in the same inbox as WhatsApp and
-- Instagram.
--
--   * messenger_pages: one connected Facebook Page per workspace. The Page
--     access token is stored encrypted by the app and never read by
--     browsers: no RLS policy, so only the server (service role) sees rows.
--   * contacts.messenger_id: a Messenger sender is a contact with a blank
--     phone and a Page-scoped ID (PSID).
--   * conversations.channel now also allows 'messenger'.
--   * ai_replies / automations: the same switches Instagram has (101).

CREATE TABLE IF NOT EXISTS messenger_pages (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  page_id              TEXT NOT NULL UNIQUE,
  name                 TEXT,
  picture_url          TEXT,
  access_token         TEXT NOT NULL,
  verify_token         TEXT,
  status               TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected')),
  last_error           TEXT,
  ai_replies           BOOLEAN NOT NULL DEFAULT TRUE,
  automations          BOOLEAN NOT NULL DEFAULT TRUE,
  connected_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  connected_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE messenger_pages ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: the server reads and writes this table.

DROP TRIGGER IF EXISTS set_updated_at ON messenger_pages;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON messenger_pages
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS messenger_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_account_messenger
  ON contacts (account_id, messenger_id)
  WHERE messenger_id IS NOT NULL;

ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_channel_check;
ALTER TABLE conversations ADD CONSTRAINT conversations_channel_check
  CHECK (channel IN ('whatsapp', 'instagram', 'messenger'));

-- Joining a team by invitation deletes the joiner's own empty workspace.
-- A workspace with a Facebook Page connected is not empty. Copy of 100's
-- version plus that one check.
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
    -- Instagram (100): a workspace with a connected Instagram account.
    UNION ALL SELECT 1 FROM instagram_accounts WHERE account_id = v_old_account_id
    -- Messenger (104): a workspace with a connected Facebook Page.
    UNION ALL SELECT 1 FROM messenger_pages WHERE account_id = v_old_account_id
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
--   SELECT position('messenger_pages' in prosrc) > 0 FROM pg_proc WHERE proname = 'redeem_invitation'; -- true
--   SELECT count(*) FROM pg_tables WHERE tablename = 'messenger_pages';                                  -- 1
--   SELECT count(*) FROM information_schema.columns WHERE table_name = 'contacts' AND column_name = 'messenger_id'; -- 1
