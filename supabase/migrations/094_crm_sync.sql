-- 094: CRM sync (roadmap #30)
--
-- A workspace connects one CRM (HubSpot, Zoho CRM or LeadSquared) with
-- keys the admin pastes in. The scheduler pushes new and changed contacts
-- to the CRM (matched by phone) and logs WhatsApp chats as notes on the
-- CRM record. Keys are stored encrypted and only the server reads them.

CREATE TABLE IF NOT EXISTS crm_connections (
  account_id       UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL CHECK (provider IN ('hubspot', 'zoho', 'leadsquared')),
  label            TEXT CHECK (label IS NULL OR char_length(label) <= 200),
  settings         JSONB NOT NULL DEFAULT '{}',
  cred_enc         TEXT NOT NULL,
  session_enc      TEXT,
  session_until    TIMESTAMPTZ,
  sync_contacts    BOOLEAN NOT NULL DEFAULT TRUE,
  log_messages     BOOLEAN NOT NULL DEFAULT TRUE,
  contacts_cursor  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  messages_cursor  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_count     INTEGER NOT NULL DEFAULT 0,
  notes_count      INTEGER NOT NULL DEFAULT 0,
  last_sync_at     TIMESTAMPTZ,
  last_error       TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  connected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE crm_connections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_connections_select ON crm_connections;
CREATE POLICY crm_connections_select ON crm_connections FOR SELECT USING (is_account_member(account_id, 'admin'::account_role_enum));
-- Browsers may read only these columns; the encrypted ones stay server-side.
REVOKE ALL ON crm_connections FROM anon, authenticated;
GRANT SELECT (account_id, provider, label, settings, sync_contacts, log_messages, contacts_cursor, synced_count, notes_count, last_sync_at, last_error, connected_at, updated_at)
  ON crm_connections TO authenticated;

-- Which CRM record each contact is, and how far its chat has been logged.
CREATE TABLE IF NOT EXISTS crm_links (
  contact_id      UUID PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider        TEXT NOT NULL CHECK (provider IN ('hubspot', 'zoho', 'leadsquared')),
  remote_id       TEXT NOT NULL CHECK (char_length(remote_id) BETWEEN 1 AND 100),
  messages_until  TIMESTAMPTZ,
  synced_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crm_links_account ON crm_links(account_id, provider);

ALTER TABLE crm_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_links_select ON crm_links;
CREATE POLICY crm_links_select ON crm_links FOR SELECT USING (is_account_member(account_id));
-- Written by the server only.

-- Contacts changed since a cursor, per workspace.
CREATE INDEX IF NOT EXISTS idx_contacts_account_updated ON contacts(account_id, updated_at);

SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-crm-sync-cron';
SELECT cron.schedule(
  'metawox-crm-sync-cron',
  '*/10 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/crm/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
