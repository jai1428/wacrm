-- Workspace activity log (roadmap #20).
--
-- Who changed what in a workspace's setup: fields, outcomes, tags,
-- templates, automations, flows, pipelines, broadcasts, links, quick
-- replies, teams and routing, members and invitations, WhatsApp, API
-- keys, webhooks, segments, companies, workspace settings, and deleted
-- contacts. Routine traffic (messages, counters, "last used" times) is
-- not logged. Secrets are never stored: for sensitive tables only the
-- names of changed settings are kept.
--
-- Rows are written by triggers (SECURITY DEFINER); owners and admins can
-- read them. Kept for one year.

CREATE TABLE IF NOT EXISTS activity_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  action        TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  entity_id     UUID,
  entity_label  TEXT,
  details       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_activity_log_account_time ON activity_log(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_log_account_entity ON activity_log(account_id, entity_type, created_at DESC);

ALTER TABLE activity_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS activity_log_select ON activity_log;
CREATE POLICY activity_log_select ON activity_log FOR SELECT USING (is_account_member(account_id, 'admin'));

-- Columns that change on their own (counters, timestamps) or say nothing.
CREATE OR REPLACE FUNCTION activity_ignored_columns() RETURNS TEXT[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['id', 'account_id', 'user_id', 'created_at', 'updated_at', 'created_by', 'created_by_user_id',
               'last_used_at', 'last_executed_at', 'execution_count', 'last_delivery_at', 'failure_count',
               'sent_count', 'delivered_count', 'read_count', 'replied_count', 'failed_count', 'total_recipients',
               'clicks', 'last_click_at', 'connected_at', 'position', 'token_hash', 'key_hash', 'from_starter_pack']
$$;

-- Generic trigger. Arguments:
--   0: entity type shown in the log (e.g. 'field')
--   1: column holding the record's name
--   2: watched columns, comma-separated, or '*' for all
--   3: 'secret' to keep only the names of changed columns
CREATE OR REPLACE FUNCTION log_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_entity  TEXT := TG_ARGV[0];
  v_labelc  TEXT := TG_ARGV[1];
  v_watch   TEXT := coalesce(TG_ARGV[2], '*');
  v_secret  BOOLEAN := coalesce(TG_ARGV[3], '') = 'secret';
  v_new     JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_old     JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_row     JSONB := coalesce(v_new, v_old);
  v_account UUID;
  v_changes JSONB := '{}'::jsonb;
  v_keys    TEXT[] := ARRAY[]::TEXT[];
  v_key     TEXT;
  v_from    JSONB;
  v_to      JSONB;
  v_details JSONB := '{}'::jsonb;
BEGIN
  v_account := CASE WHEN TG_TABLE_NAME = 'accounts' THEN (v_row ->> 'id')::uuid ELSE (v_row ->> 'account_id')::uuid END;
  IF v_account IS NULL THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    FOR v_key IN SELECT jsonb_object_keys(v_new) LOOP
      CONTINUE WHEN v_key = ANY (activity_ignored_columns());
      CONTINUE WHEN v_watch <> '*' AND NOT (v_key = ANY (string_to_array(v_watch, ',')));
      v_from := v_old -> v_key;
      v_to := v_new -> v_key;
      CONTINUE WHEN v_from IS NOT DISTINCT FROM v_to;
      v_keys := v_keys || v_key;
      IF NOT v_secret
         AND jsonb_typeof(coalesce(v_to, 'null')) IN ('string', 'number', 'boolean', 'null')
         AND jsonb_typeof(coalesce(v_from, 'null')) IN ('string', 'number', 'boolean', 'null')
         AND length(coalesce(v_to #>> '{}', '')) <= 120 AND length(coalesce(v_from #>> '{}', '')) <= 120 THEN
        v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_object('from', v_from, 'to', v_to));
      END IF;
    END LOOP;
    IF cardinality(v_keys) = 0 THEN
      RETURN NULL;
    END IF;
    v_details := jsonb_build_object('changed', to_jsonb(v_keys));
    IF v_changes <> '{}'::jsonb THEN
      v_details := v_details || jsonb_build_object('changes', v_changes);
    END IF;
  END IF;

  INSERT INTO activity_log(account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
  VALUES (v_account, auth.uid(),
          CASE TG_OP WHEN 'INSERT' THEN 'created' WHEN 'UPDATE' THEN 'updated' ELSE 'deleted' END,
          v_entity,
          CASE WHEN (v_row ->> 'id') ~ '^[0-9a-fA-F-]{36}$' THEN (v_row ->> 'id')::uuid END,
          left(coalesce(nullif(v_row ->> v_labelc, ''), CASE WHEN TG_TABLE_NAME = 'contacts' THEN v_row ->> 'phone' END), 120),
          v_details);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- The log must never block the change itself.
  RAISE WARNING 'activity log skipped for %: %', TG_TABLE_NAME, SQLERRM;
  RETURN NULL;
END;
$$;

-- Members: joined, left (or removed) and role changes.
CREATE OR REPLACE FUNCTION log_member_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name TEXT := left(coalesce(nullif(NEW.full_name, ''), NEW.email, 'A member'), 120);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.account_id IS NOT NULL THEN
      INSERT INTO activity_log(account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
      VALUES (NEW.account_id, auth.uid(), 'member_joined', 'member', NEW.user_id, v_name,
              jsonb_build_object('role', NEW.account_role));
    END IF;
    RETURN NULL;
  END IF;
  IF NEW.account_id IS DISTINCT FROM OLD.account_id THEN
    IF OLD.account_id IS NOT NULL THEN
      INSERT INTO activity_log(account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
      VALUES (OLD.account_id, auth.uid(), 'member_left', 'member', NEW.user_id, v_name, '{}'::jsonb);
    END IF;
    IF NEW.account_id IS NOT NULL THEN
      INSERT INTO activity_log(account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
      VALUES (NEW.account_id, auth.uid(), 'member_joined', 'member', NEW.user_id, v_name,
              jsonb_build_object('role', NEW.account_role));
    END IF;
  ELSIF NEW.account_role IS DISTINCT FROM OLD.account_role THEN
    INSERT INTO activity_log(account_id, actor_user_id, action, entity_type, entity_id, entity_label, details)
    VALUES (NEW.account_id, auth.uid(), 'role_changed', 'member', NEW.user_id, v_name,
            jsonb_build_object('changes', jsonb_build_object('account_role',
              jsonb_build_object('from', OLD.account_role, 'to', NEW.account_role))));
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'member activity log skipped: %', SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_activity_member ON profiles;
CREATE TRIGGER trg_activity_member AFTER INSERT OR UPDATE OF account_id, account_role ON profiles
  FOR EACH ROW EXECUTE FUNCTION log_member_activity();

-- Wire up the tables: (table, entity, name column, watched columns, secret?)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('custom_fields',        'field',       'field_name', '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('lead_dispositions',    'outcome',     'label',      '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('tags',                 'tag',         'name',       '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('message_templates',    'template',    'name',       'status,category,language,body_text,header_type,footer_text', '', 'INSERT OR UPDATE OR DELETE'),
    ('automations',          'automation',  'name',       '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('flows',                'flow',        'name',       'name,description,status,trigger_type',     '',       'INSERT OR UPDATE OR DELETE'),
    ('pipelines',            'pipeline',    'name',       '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('broadcasts',           'broadcast',   'name',       'name,status,scheduled_at,template_name',   '',       'INSERT OR UPDATE OR DELETE'),
    ('wa_links',             'link',        'label',      'label,slug,phone,message',                 '',       'INSERT OR UPDATE OR DELETE'),
    ('quick_replies',        'quick_reply', 'title',      '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('teams',                'team',        'name',       '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('routing_settings',     'routing',     '-',          '*',                                         '',       'INSERT OR UPDATE'),
    ('account_invitations',  'invitation',  'label',      'role',                                      'secret', 'INSERT OR DELETE'),
    ('whatsapp_config',      'whatsapp',    'phone_number_id', '*',                                    'secret', 'INSERT OR UPDATE OR DELETE'),
    ('api_keys',             'api_key',     'name',       'name,scopes,expires_at,revoked_at',        'secret', 'INSERT OR UPDATE OR DELETE'),
    ('webhook_endpoints',    'webhook',     '-',          'url,events,is_active,secret',              'secret', 'INSERT OR UPDATE OR DELETE'),
    ('contact_segments',     'segment',     'name',       'name,shared,filters',                      '',       'INSERT OR UPDATE OR DELETE'),
    ('companies',            'company',     'name',       '*',                                         '',       'INSERT OR UPDATE OR DELETE'),
    ('accounts',             'workspace',   'name',       'name,industry,reopen_template_name,reopen_template_language,default_currency', '', 'UPDATE'),
    ('contacts',             'contact',     'name',       '*',                                         '',       'DELETE')
  ) AS t(tbl, entity, label_col, watch, secret, ops)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('DROP TRIGGER IF EXISTS trg_activity_log ON public.%I', r.tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_activity_log AFTER %s ON public.%I FOR EACH ROW EXECUTE FUNCTION log_activity(%L, %L, %L, %L)',
      r.ops, r.tbl, r.entity, r.label_col, r.watch, r.secret);
  END LOOP;
END $$;

-- Keep a year of history.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'metawox-activity-retention';
    PERFORM cron.schedule('metawox-activity-retention', '17 3 * * *',
      $cron$DELETE FROM public.activity_log WHERE created_at < NOW() - INTERVAL '365 days'$cron$);
  END IF;
END $$;
