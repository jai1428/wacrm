-- 098: Security and privacy controls (roadmap #38)
--
--   * account_security: one row per workspace with
--       - require_two_step: every member must use an authenticator app.
--         Enforced in the app AND in the database: is_account_member()
--         refuses sessions that have not passed 2-step (JWT aal2).
--       - ip_rules*: allowed IP addresses for the app (owners are never
--         blocked, so a workspace cannot lock itself out). Checked by
--         the app; optional for API keys.
--       - message / media retention in days (NULL = keep forever).
--       - deletion_scheduled_for: the owner asked to delete the
--         workspace; it is purged after that time unless cancelled.
--   * my_security_policy(): what the app needs to gate a request.
--   * erase_contact(): delete one person and everything about them.
--   * helpers for the daily privacy job (retention + deletion).

-- ------------------------------------------------------------
-- Settings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_security (
  account_id              UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  require_two_step        BOOLEAN NOT NULL DEFAULT FALSE,
  ip_rules_enabled        BOOLEAN NOT NULL DEFAULT FALSE,
  ip_rules                TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(ip_rules) <= 50),
  ip_rules_for_api_keys   BOOLEAN NOT NULL DEFAULT FALSE,
  message_retention_days  INTEGER CHECK (message_retention_days IS NULL OR message_retention_days BETWEEN 30 AND 3650),
  media_retention_days    INTEGER CHECK (media_retention_days IS NULL OR media_retention_days BETWEEN 7 AND 3650),
  deletion_scheduled_for  TIMESTAMPTZ,
  deletion_requested_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT ip_rules_enabled OR cardinality(ip_rules) > 0)
);

ALTER TABLE account_security ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_security_select ON account_security;
CREATE POLICY account_security_select ON account_security FOR SELECT USING (is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS account_security_insert ON account_security;
CREATE POLICY account_security_insert ON account_security FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS account_security_update ON account_security;
CREATE POLICY account_security_update ON account_security FOR UPDATE
  USING (is_account_member(account_id, 'admin')) WITH CHECK (is_account_member(account_id, 'admin'));
GRANT SELECT, INSERT, UPDATE ON account_security TO authenticated;

-- IP rules and workspace deletion are the owner's alone.
CREATE OR REPLACE FUNCTION account_security_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_at := NOW();
  IF auth.uid() IS NULL THEN
    RETURN NEW; -- server jobs
  END IF;
  IF (TG_OP = 'INSERT' AND (NEW.ip_rules_enabled OR cardinality(NEW.ip_rules) > 0 OR NEW.ip_rules_for_api_keys
                             OR NEW.deletion_scheduled_for IS NOT NULL))
     OR (TG_OP = 'UPDATE' AND (NEW.ip_rules_enabled IS DISTINCT FROM OLD.ip_rules_enabled
                             OR NEW.ip_rules IS DISTINCT FROM OLD.ip_rules
                             OR NEW.ip_rules_for_api_keys IS DISTINCT FROM OLD.ip_rules_for_api_keys
                             OR NEW.deletion_scheduled_for IS DISTINCT FROM OLD.deletion_scheduled_for)) THEN
    IF NOT is_account_member(NEW.account_id, 'owner') THEN
      RAISE EXCEPTION 'Only the workspace owner can change this' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_account_security_guard ON account_security;
CREATE TRIGGER trg_account_security_guard BEFORE INSERT OR UPDATE ON account_security
  FOR EACH ROW EXECUTE FUNCTION account_security_guard();

-- Activity log (see 086).
DROP TRIGGER IF EXISTS trg_activity_security ON account_security;
CREATE TRIGGER trg_activity_security AFTER INSERT OR UPDATE ON account_security
  FOR EACH ROW EXECUTE FUNCTION log_activity('security', '-',
    'require_two_step,ip_rules_enabled,ip_rules,ip_rules_for_api_keys,message_retention_days,media_retention_days,deletion_scheduled_for', '');

-- ------------------------------------------------------------
-- Membership check: now also requires 2-step when the workspace does.
-- Same signature and grants as 017. A session that has not passed
-- 2-step (JWT claim aal = 'aal1') sees nothing of such a workspace.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_account_member(
  target_account_id UUID,
  min_role account_role_enum DEFAULT 'viewer'
) RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM profiles p
    WHERE p.user_id = auth.uid()
      AND p.account_id = target_account_id
      AND CASE p.account_role
            WHEN 'owner'  THEN 4
            WHEN 'admin'  THEN 3
            WHEN 'agent'  THEN 2
            WHEN 'viewer' THEN 1
          END
        >=
          CASE min_role
            WHEN 'owner'  THEN 4
            WHEN 'admin'  THEN 3
            WHEN 'agent'  THEN 2
            WHEN 'viewer' THEN 1
          END
      AND (
        coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
        OR NOT EXISTS (
          SELECT 1 FROM account_security s
          WHERE s.account_id = target_account_id AND s.require_two_step
        )
      )
  );
$$;
ALTER FUNCTION is_account_member(UUID, account_role_enum) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION is_account_member(UUID, account_role_enum) TO authenticated, service_role;

-- ------------------------------------------------------------
-- What the app needs to gate a request, for the signed-in person.
-- ip_rules is only returned when it applies to them (not owners).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION my_security_policy() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'account_id', p.account_id,
    'role', p.account_role,
    'require_two_step', coalesce(s.require_two_step, FALSE),
    'ip_rules', CASE WHEN coalesce(s.ip_rules_enabled, FALSE) AND p.account_role <> 'owner'
                     THEN to_jsonb(s.ip_rules) END,
    'deletion_scheduled_for', s.deletion_scheduled_for
  )
  FROM profiles p
  LEFT JOIN account_security s ON s.account_id = p.account_id
  WHERE p.user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION my_security_policy() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_security_policy() TO authenticated;

-- ------------------------------------------------------------
-- Erase one contact and everything about them (right to erasure).
-- Returns the chat media URLs of their messages so the server can
-- remove the files from storage.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION erase_contact(p_contact_id UUID) RETURNS TEXT[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_account UUID;
  v_media   TEXT[];
BEGIN
  SELECT account_id INTO v_account FROM contacts WHERE id = p_contact_id;
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'Contact not found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NOT NULL AND NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'Only owners and admins can erase a contact' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(array_agg(DISTINCT m.media_url), '{}') INTO v_media
  FROM messages m JOIN conversations c ON c.id = m.conversation_id
  WHERE c.contact_id = p_contact_id AND m.media_url LIKE '/api/media/%';

  -- Rows that keep a copy of personal details after the contact is gone.
  DELETE FROM store_orders          WHERE contact_id = p_contact_id;
  DELETE FROM store_carts           WHERE contact_id = p_contact_id;
  DELETE FROM shipments             WHERE contact_id = p_contact_id;
  DELETE FROM web_chat_sessions     WHERE contact_id = p_contact_id;
  DELETE FROM inbound_hook_events   WHERE contact_id = p_contact_id;
  DELETE FROM conversation_insights WHERE contact_id = p_contact_id;
  DELETE FROM notifications         WHERE contact_id = p_contact_id;
  DELETE FROM broadcast_recipients  WHERE contact_id = p_contact_id;
  DELETE FROM automation_logs       WHERE contact_id = p_contact_id;
  DELETE FROM automation_pending_executions WHERE contact_id = p_contact_id;
  DELETE FROM flow_runs             WHERE contact_id = p_contact_id;

  -- The activity log may name them (phone or name as the label).
  UPDATE activity_log SET entity_label = NULL, details = '{}'::jsonb
  WHERE account_id = v_account AND entity_type = 'contact' AND entity_id = p_contact_id;

  -- Conversations, messages, notes, tags, field values, history, form
  -- answers, bookings and ad clicks go with the contact (ON DELETE CASCADE).
  DELETE FROM contacts WHERE id = p_contact_id;

  INSERT INTO activity_log(account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
  VALUES (v_account, auth.uid(), 'erased', 'contact', NULL, NULL, '{}'::jsonb);

  RETURN v_media;
END;
$$;
REVOKE ALL ON FUNCTION erase_contact(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION erase_contact(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------
-- Privacy job helpers (server only).
-- ------------------------------------------------------------

-- Delete up to p_limit messages older than p_days in one workspace.
-- Returns how many went and the chat media URLs they pointed to.
CREATE OR REPLACE FUNCTION privacy_purge_messages(p_account UUID, p_days INTEGER, p_limit INTEGER DEFAULT 2000)
RETURNS TABLE (deleted INTEGER, media TEXT[])
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH doomed AS (
    SELECT m.id, m.media_url
    FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = p_account
      AND m.created_at < NOW() - make_interval(days => p_days)
    LIMIT p_limit
  ), gone AS (
    DELETE FROM messages m USING doomed d WHERE m.id = d.id RETURNING d.media_url
  )
  SELECT count(*)::INTEGER,
         coalesce(array_agg(media_url) FILTER (WHERE media_url LIKE '/api/media/%'), '{}')
  FROM gone;
$$;

-- Storage objects of a workspace in one bucket, oldest first, created
-- before p_before (NULL = any age).
CREATE OR REPLACE FUNCTION privacy_storage_objects(p_account UUID, p_bucket TEXT, p_before TIMESTAMPTZ, p_limit INTEGER DEFAULT 500)
RETURNS TABLE (name TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public, storage AS $$
  SELECT o.name
  FROM storage.objects o
  WHERE o.bucket_id = p_bucket
    AND o.name LIKE 'account-' || p_account::text || '/%'
    AND (p_before IS NULL OR o.created_at < p_before)
  ORDER BY o.created_at
  LIMIT p_limit;
$$;

-- After files are removed, messages that showed them lose the link.
CREATE OR REPLACE FUNCTION privacy_clear_media_urls(p_urls TEXT[]) RETURNS INTEGER
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH upd AS (
    UPDATE messages SET media_url = NULL WHERE media_url = ANY (p_urls) RETURNING 1
  )
  SELECT count(*)::INTEGER FROM upd;
$$;

REVOKE ALL ON FUNCTION privacy_purge_messages(UUID, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION privacy_storage_objects(UUID, TEXT, TIMESTAMPTZ, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION privacy_clear_media_urls(TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION privacy_purge_messages(UUID, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION privacy_storage_objects(UUID, TEXT, TIMESTAMPTZ, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION privacy_clear_media_urls(TEXT[]) TO service_role;

-- ------------------------------------------------------------
-- Hourly job: retention and scheduled workspace deletions (big
-- backlogs are worked off in batches over several runs).
-- ------------------------------------------------------------
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-privacy-cron';
SELECT cron.schedule(
  'metawox-privacy-cron',
  '23 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/privacy/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
