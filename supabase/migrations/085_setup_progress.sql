-- Home setup checklist (roadmap #19).
--
-- One call returns which setup steps the signed-in user's workspace has
-- done, grouped on the home screen as Capture, Nurture and Convert.
-- Reads only the caller's own workspace and returns only yes/no flags.

CREATE OR REPLACE FUNCTION public.setup_progress()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_account UUID;
BEGIN
  SELECT account_id INTO v_account FROM profiles WHERE user_id = auth.uid();
  IF v_account IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;
  RETURN jsonb_build_object(
    -- Capture
    'whatsapp', EXISTS (SELECT 1 FROM whatsapp_config WHERE account_id = v_account AND status = 'connected'),
    'contacts', EXISTS (SELECT 1 FROM contacts WHERE account_id = v_account),
    'fields', EXISTS (SELECT 1 FROM custom_fields WHERE account_id = v_account),
    'link', EXISTS (SELECT 1 FROM wa_links WHERE account_id = v_account),
    -- Nurture
    'template', EXISTS (SELECT 1 FROM message_templates WHERE account_id = v_account AND status = 'APPROVED'),
    'reopen', EXISTS (SELECT 1 FROM accounts WHERE id = v_account AND reopen_template_name IS NOT NULL),
    'broadcast', EXISTS (SELECT 1 FROM broadcasts WHERE account_id = v_account AND status <> 'draft'),
    'automation', EXISTS (SELECT 1 FROM automations WHERE account_id = v_account AND is_active)
               OR EXISTS (SELECT 1 FROM flows WHERE account_id = v_account AND status = 'active'),
    -- Convert
    'pipeline', EXISTS (SELECT 1 FROM deals WHERE account_id = v_account),
    'outcome', EXISTS (SELECT 1 FROM contacts WHERE account_id = v_account AND disposition_id IS NOT NULL),
    'teammate', (SELECT count(*) FROM profiles WHERE account_id = v_account) > 1,
    'routing', EXISTS (SELECT 1 FROM routing_settings WHERE account_id = v_account AND enabled)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.setup_progress() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.setup_progress() TO authenticated;
