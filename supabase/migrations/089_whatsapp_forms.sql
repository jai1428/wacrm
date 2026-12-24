-- 089: WhatsApp Forms (roadmap #24)
--
-- A form is built in Metawox and published to Meta as a one-screen
-- WhatsApp Flow. An agent sends it in a chat; the customer fills it in
-- inside WhatsApp and the answers come back on the webhook, are kept as
-- a response and saved onto the contact (name, email, custom fields).

CREATE TABLE IF NOT EXISTS wa_forms (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  category       TEXT NOT NULL DEFAULT 'LEAD_GENERATION'
                 CHECK (category IN ('LEAD_GENERATION', 'APPOINTMENT_BOOKING', 'CONTACT_US', 'CUSTOMER_SUPPORT', 'SURVEY', 'OTHER')),
  -- The form itself: { title, intro, submit_label, fields: [...] } (see src/lib/forms/form-def.ts)
  definition     JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- The chat message that carries the form.
  message_body   TEXT NOT NULL DEFAULT 'Please fill in this short form.' CHECK (char_length(message_body) BETWEEN 1 AND 1024),
  button_label   TEXT NOT NULL DEFAULT 'Open form' CHECK (char_length(button_label) BETWEEN 1 AND 20),
  -- After a submission: optional tag and lead outcome, and a thank-you reply.
  on_submit_tag_id         UUID REFERENCES tags(id) ON DELETE SET NULL,
  on_submit_disposition_id UUID REFERENCES lead_dispositions(id) ON DELETE SET NULL,
  thank_you_text           TEXT CHECK (thank_you_text IS NULL OR char_length(thank_you_text) <= 1000),
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'error')),
  meta_flow_id   TEXT CHECK (meta_flow_id IS NULL OR meta_flow_id ~ '^[0-9]{5,30}$'),
  -- What Meta has: edits after publishing need publishing again.
  published_definition JSONB,
  published_at   TIMESTAMPTZ,
  last_error     TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 1000),
  archived       BOOLEAN NOT NULL DEFAULT FALSE,
  created_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_forms_account ON wa_forms(account_id, archived, updated_at DESC);

ALTER TABLE wa_forms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wa_forms_select ON wa_forms;
DROP POLICY IF EXISTS wa_forms_insert ON wa_forms;
DROP POLICY IF EXISTS wa_forms_update ON wa_forms;
DROP POLICY IF EXISTS wa_forms_delete ON wa_forms;
CREATE POLICY wa_forms_select ON wa_forms FOR SELECT USING (is_account_member(account_id));
CREATE POLICY wa_forms_insert ON wa_forms FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'::account_role_enum));
CREATE POLICY wa_forms_update ON wa_forms FOR UPDATE USING (is_account_member(account_id, 'admin'::account_role_enum));
CREATE POLICY wa_forms_delete ON wa_forms FOR DELETE USING (is_account_member(account_id, 'admin'::account_role_enum));

-- Publishing state is written by the server only: an admin editing the
-- form can't mark it published or point it at another Meta flow.
CREATE OR REPLACE FUNCTION public.wa_forms_guard()
RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_setting('role', true) = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.status := 'draft';
      NEW.meta_flow_id := NULL;
      NEW.published_definition := NULL;
      NEW.published_at := NULL;
      NEW.last_error := NULL;
      NEW.created_by := auth.uid();
    ELSE
      NEW.status := OLD.status;
      NEW.meta_flow_id := OLD.meta_flow_id;
      NEW.published_definition := OLD.published_definition;
      NEW.published_at := OLD.published_at;
      NEW.last_error := OLD.last_error;
      NEW.created_by := OLD.created_by;
      NEW.account_id := OLD.account_id;
    END IF;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_wa_forms_guard ON wa_forms;
CREATE TRIGGER trg_wa_forms_guard
  BEFORE INSERT OR UPDATE ON wa_forms
  FOR EACH ROW EXECUTE FUNCTION public.wa_forms_guard();

-- Each time a form goes out. Its id is the flow token Meta returns with
-- the answers; the fields are copied so answers read correctly even if
-- the form is changed later.
CREATE TABLE IF NOT EXISTS wa_form_sends (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  form_id         UUID NOT NULL REFERENCES wa_forms(id) ON DELETE CASCADE,
  contact_id      UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  meta_flow_id    TEXT NOT NULL,
  fields          JSONB NOT NULL DEFAULT '[]'::jsonb,
  sent_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  responded_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_wa_form_sends_form ON wa_form_sends(form_id, sent_at DESC);

ALTER TABLE wa_form_sends ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wa_form_sends_select ON wa_form_sends;
CREATE POLICY wa_form_sends_select ON wa_form_sends FOR SELECT USING (is_account_member(account_id));

CREATE TABLE IF NOT EXISTS wa_form_responses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  form_id         UUID NOT NULL REFERENCES wa_forms(id) ON DELETE CASCADE,
  send_id         UUID REFERENCES wa_form_sends(id) ON DELETE SET NULL,
  contact_id      UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  -- [{ key, label, text, list?, target }]
  answers         JSONB NOT NULL DEFAULT '[]'::jsonb,
  wa_message_id   TEXT CHECK (wa_message_id IS NULL OR char_length(wa_message_id) <= 256),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_form_responses_message ON wa_form_responses(account_id, wa_message_id) WHERE wa_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wa_form_responses_form ON wa_form_responses(form_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_form_responses_contact ON wa_form_responses(contact_id, created_at DESC);

ALTER TABLE wa_form_responses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS wa_form_responses_select ON wa_form_responses;
CREATE POLICY wa_form_responses_select ON wa_form_responses FOR SELECT USING (is_account_member(account_id));

-- Sends and responses per form, for the Forms list.
CREATE OR REPLACE FUNCTION public.wa_form_stats()
RETURNS TABLE (form_id UUID, sends BIGINT, responses BIGINT, last_response TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT f.id,
         (SELECT count(*) FROM wa_form_sends s WHERE s.form_id = f.id),
         (SELECT count(*) FROM wa_form_responses r WHERE r.form_id = f.id),
         (SELECT max(created_at) FROM wa_form_responses r WHERE r.form_id = f.id)
    FROM wa_forms f
$$;
REVOKE ALL ON FUNCTION public.wa_form_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wa_form_stats() TO authenticated;

-- ------------------------------------------------------------
-- Joining a team: a workspace with forms counts as having data
-- (same as 083, plus wa_forms; sends and responses only exist with forms).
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
