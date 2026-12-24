-- 090: Incoming webhooks (roadmap #29)
--
-- Each workspace can create secret URLs that outside tools (Pabbly,
-- Zapier, Make, n8n, website forms, Google Sheets) post to. The first
-- request is kept as a sample so the admin can map its fields; after that
-- every request creates or updates a contact and can send a template.

CREATE TABLE IF NOT EXISTS inbound_hooks (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name             TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  -- The secret part of the URL: /api/hooks/<path_id>. 64 hex characters.
  path_id          TEXT NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  enabled          BOOLEAN NOT NULL DEFAULT TRUE,
  -- See HookMapping in src/lib/integrations/inbound.ts
  mapping          JSONB NOT NULL DEFAULT '{"country_code":"91","fields":[],"tag_names":[],"template":null}'::jsonb,
  sample_payload   JSONB,
  sample_at        TIMESTAMPTZ,
  -- While set and in the future, the next request is kept as a new sample
  -- instead of being processed ("Capture a new sample").
  listening_until  TIMESTAMPTZ,
  received_count   INTEGER NOT NULL DEFAULT 0,
  error_count      INTEGER NOT NULL DEFAULT 0,
  last_received_at TIMESTAMPTZ,
  last_error       TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inbound_hooks_account ON inbound_hooks(account_id, created_at DESC);

ALTER TABLE inbound_hooks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inbound_hooks_select ON inbound_hooks;
DROP POLICY IF EXISTS inbound_hooks_insert ON inbound_hooks;
DROP POLICY IF EXISTS inbound_hooks_update ON inbound_hooks;
DROP POLICY IF EXISTS inbound_hooks_delete ON inbound_hooks;
-- The URL is a secret: only owners and admins see or manage it.
CREATE POLICY inbound_hooks_select ON inbound_hooks FOR SELECT USING (is_account_member(account_id, 'admin'::account_role_enum));
CREATE POLICY inbound_hooks_insert ON inbound_hooks FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'::account_role_enum));
CREATE POLICY inbound_hooks_update ON inbound_hooks FOR UPDATE USING (is_account_member(account_id, 'admin'::account_role_enum));
CREATE POLICY inbound_hooks_delete ON inbound_hooks FOR DELETE USING (is_account_member(account_id, 'admin'::account_role_enum));

-- Admins edit the name, switch and mapping; the URL and counters are
-- the server's (a new URL comes from new_inbound_hook_url).
CREATE OR REPLACE FUNCTION public.inbound_hooks_guard()
RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  -- current_user, not the role setting: inside new_inbound_hook_url
  -- (SECURITY DEFINER) it is the owner, so the new URL is kept.
  IF current_user = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.path_id := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
      NEW.received_count := 0;
      NEW.error_count := 0;
      NEW.last_received_at := NULL;
      NEW.last_error := NULL;
      NEW.sample_payload := NULL;
      NEW.sample_at := NULL;
      NEW.created_by := auth.uid();
    ELSE
      NEW.account_id := OLD.account_id;
      NEW.path_id := OLD.path_id;
      NEW.received_count := OLD.received_count;
      NEW.error_count := OLD.error_count;
      NEW.last_received_at := OLD.last_received_at;
      NEW.last_error := OLD.last_error;
      NEW.created_by := OLD.created_by;
      -- Clearing the sample (to capture a new one) is allowed; setting one isn't.
      IF NEW.sample_payload IS NOT NULL AND NEW.sample_payload IS DISTINCT FROM OLD.sample_payload THEN
        NEW.sample_payload := OLD.sample_payload;
        NEW.sample_at := OLD.sample_at;
      END IF;
    END IF;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_inbound_hooks_guard ON inbound_hooks;
CREATE TRIGGER trg_inbound_hooks_guard
  BEFORE INSERT OR UPDATE ON inbound_hooks
  FOR EACH ROW EXECUTE FUNCTION public.inbound_hooks_guard();

-- A new secret URL; the old one stops working at once.
CREATE OR REPLACE FUNCTION public.new_inbound_hook_url(p_hook_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_account UUID;
  v_path TEXT := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  SELECT account_id INTO v_account FROM inbound_hooks WHERE id = p_hook_id;
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin'::account_role_enum) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  -- Runs as the function owner, so the guard leaves the URL alone.
  UPDATE inbound_hooks SET path_id = v_path WHERE id = p_hook_id;
  RETURN v_path;
END;
$$;
REVOKE ALL ON FUNCTION public.new_inbound_hook_url(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.new_inbound_hook_url(UUID) TO authenticated;

-- Recent requests, for the "what happened" list. Kept 30 days.
CREATE TABLE IF NOT EXISTS inbound_hook_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  hook_id     UUID NOT NULL REFERENCES inbound_hooks(id) ON DELETE CASCADE,
  status      TEXT NOT NULL CHECK (status IN ('sample', 'ok', 'partial', 'error', 'off')),
  message     TEXT CHECK (message IS NULL OR char_length(message) <= 500),
  payload     JSONB,
  contact_id  UUID REFERENCES contacts(id) ON DELETE SET NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_inbound_hook_events_hook ON inbound_hook_events(hook_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_inbound_hook_events_age ON inbound_hook_events(received_at);

ALTER TABLE inbound_hook_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inbound_hook_events_select ON inbound_hook_events;
CREATE POLICY inbound_hook_events_select ON inbound_hook_events FOR SELECT USING (is_account_member(account_id, 'admin'::account_role_enum));

SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-inbound-hook-events-retention';
SELECT cron.schedule(
  'metawox-inbound-hook-events-retention',
  '17 3 * * *',
  $$ DELETE FROM public.inbound_hook_events WHERE received_at < NOW() - INTERVAL '30 days' $$
);

-- Joining a team: a workspace with incoming webhooks counts as having
-- data, like API keys (same as 089, plus inbound_hooks).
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
