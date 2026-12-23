-- 074: WhatsApp short links (metawox.com/l/<slug>).
--
-- A short link opens a chat with the workspace's WhatsApp number with a
-- message already typed. Each open is counted, so a workspace can see
-- which link, poster or ad brings people in.

CREATE TABLE IF NOT EXISTS wa_links (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  slug        TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  label       TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  phone       TEXT NOT NULL CHECK (phone ~ '^[0-9]{8,15}$'),
  message     TEXT CHECK (message IS NULL OR char_length(message) <= 1000),
  clicks      INTEGER NOT NULL DEFAULT 0,
  last_click_at TIMESTAMPTZ,
  created_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_links_account ON wa_links(account_id, created_at DESC);

ALTER TABLE wa_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_links_select ON wa_links;
DROP POLICY IF EXISTS wa_links_insert ON wa_links;
DROP POLICY IF EXISTS wa_links_update ON wa_links;
DROP POLICY IF EXISTS wa_links_delete ON wa_links;
CREATE POLICY wa_links_select ON wa_links FOR SELECT USING (is_account_member(account_id));
CREATE POLICY wa_links_insert ON wa_links FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY wa_links_update ON wa_links FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY wa_links_delete ON wa_links FOR DELETE USING (is_account_member(account_id, 'agent'));

-- Public: returns where to send the visitor and, unless p_count is
-- false (link-preview bots), counts the open. Only the number and the
-- message come back, never the workspace.
DROP FUNCTION IF EXISTS wa_link_open(TEXT);
CREATE OR REPLACE FUNCTION wa_link_open(p_slug TEXT, p_count BOOLEAN DEFAULT TRUE)
RETURNS TABLE(phone TEXT, message TEXT)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_count THEN
    RETURN QUERY
      UPDATE wa_links l
         SET clicks = l.clicks + 1,
             last_click_at = NOW()
       WHERE l.slug = lower(p_slug)
      RETURNING l.phone, l.message;
  ELSE
    RETURN QUERY
      SELECT l.phone, l.message FROM wa_links l WHERE l.slug = lower(p_slug);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION wa_link_open(TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wa_link_open(TEXT, BOOLEAN) TO anon, authenticated, service_role;

-- Joining another workspace deletes the old one only if it holds no
-- data; short links count as data.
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
    UNION ALL SELECT 1 FROM wa_links WHERE account_id = v_old_account_id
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
