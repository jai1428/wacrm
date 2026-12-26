-- 100: Instagram channel, part 1 (roadmap #35)
--
-- Instagram DMs in the same inbox as WhatsApp.
--
--   * instagram_accounts: one connected Instagram professional account
--     per workspace (Instagram API with Instagram Login). The access
--     token is stored encrypted by the app and never read by browsers:
--     no RLS policy, so only the server (service role) can see rows.
--   * contacts.instagram_id / instagram_username: an Instagram sender
--     is a contact with a blank phone and an Instagram-scoped ID.
--     (The phone uniqueness index already skips blank numbers.)
--   * conversations.channel: 'whatsapp' (default) or 'instagram'. The
--     WhatsApp send path refuses Instagram threads, so automations,
--     AI replies, flows and the API can't send one through WhatsApp.
--   * Instagram's message id goes in messages.message_id, which is
--     already unique per conversation (de-duplicates webhook retries
--     and echoes of our own sends).
--   * metawox-instagram-cron: daily refresh of long-lived tokens
--     (they last 60 days).

CREATE TABLE IF NOT EXISTS instagram_accounts (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id           UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  ig_user_id           TEXT NOT NULL UNIQUE,
  username             TEXT,
  name                 TEXT,
  profile_picture_url  TEXT,
  access_token         TEXT NOT NULL,
  token_expires_at     TIMESTAMPTZ,
  verify_token         TEXT,
  status               TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected')),
  last_error           TEXT,
  connected_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  connected_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE instagram_accounts ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: the server reads and writes this table.

DROP TRIGGER IF EXISTS set_updated_at ON instagram_accounts;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON instagram_accounts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS instagram_id TEXT;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS instagram_username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_account_instagram
  ON contacts (account_id, instagram_id)
  WHERE instagram_id IS NOT NULL;

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE conversations DROP CONSTRAINT IF EXISTS conversations_channel_check;
ALTER TABLE conversations ADD CONSTRAINT conversations_channel_check
  CHECK (channel IN ('whatsapp', 'instagram'));
CREATE INDEX IF NOT EXISTS idx_conversations_account_channel
  ON conversations (account_id, channel, last_message_at DESC);

-- Daily token refresh.
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-instagram-cron';
SELECT cron.schedule(
  'metawox-instagram-cron',
  '41 3 * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/instagram/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);

-- Joining a team by invitation deletes the joiner's own empty workspace.
-- A workspace with Instagram connected is not empty (same rule as
-- WhatsApp). Copy of 099's version plus that one check.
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
--   SELECT position('instagram_accounts' in prosrc) > 0 FROM pg_proc WHERE proname = 'redeem_invitation'; -- true
--   SELECT count(*) FROM pg_tables WHERE tablename = 'instagram_accounts';                                  -- 1
--   SELECT count(*) FROM information_schema.columns WHERE table_name = 'conversations' AND column_name = 'channel'; -- 1
--   SELECT schedule FROM cron.job WHERE jobname = 'metawox-instagram-cron';                                  -- 41 3 * * *
