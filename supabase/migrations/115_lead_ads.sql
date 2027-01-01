-- 115: Meta Lead Ads (roadmap #72).
--
-- Facebook and Instagram lead forms on a workspace's connected Page
-- (messenger_pages) become contacts in real time (Page webhook field
-- "leadgen"), with a scheduler every 15 minutes that fetches anything the
-- webhook missed.
--
--   * lead_ad_forms: the Page's lead forms and what to do with each one
--     (on/off, tags, which answer goes into which contact field, an
--     optional WhatsApp template to greet the lead).
--   * lead_ad_leads: every lead received, once (leadgen_id), with the ad
--     and campaign it came from, the form answers and what happened.
--   * messenger_pages.leadgen_at: when the Page was subscribed to leads.

ALTER TABLE messenger_pages ADD COLUMN IF NOT EXISTS leadgen_at TIMESTAMPTZ;
ALTER TABLE messenger_pages ADD COLUMN IF NOT EXISTS leadgen_error TEXT
  CHECK (leadgen_error IS NULL OR char_length(leadgen_error) <= 500);

CREATE TABLE IF NOT EXISTS lead_ad_forms (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  page_id         TEXT NOT NULL CHECK (page_id ~ '^[0-9]{5,30}$'),
  form_id         TEXT NOT NULL CHECK (form_id ~ '^[0-9]{5,30}$'),
  name            TEXT CHECK (name IS NULL OR char_length(name) <= 300),
  status          TEXT CHECK (status IS NULL OR char_length(status) <= 40),
  questions       JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  tag_names       TEXT[] NOT NULL DEFAULT '{}',
  field_map       JSONB NOT NULL DEFAULT '{}'::jsonb,
  template        JSONB,
  leads_received  INTEGER NOT NULL DEFAULT 0,
  last_lead_at    TIMESTAMPTZ,
  last_polled_at  TIMESTAMPTZ,
  imported_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, form_id)
);
CREATE INDEX IF NOT EXISTS idx_lead_ad_forms_form ON lead_ad_forms (form_id);
ALTER TABLE lead_ad_forms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lead_ad_forms_select ON lead_ad_forms;
CREATE POLICY lead_ad_forms_select ON lead_ad_forms FOR SELECT USING (is_account_member(account_id));
-- Written only by the server.

CREATE TABLE IF NOT EXISTS lead_ad_leads (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  leadgen_id     TEXT NOT NULL CHECK (leadgen_id ~ '^[0-9]{5,30}$'),
  page_id        TEXT NOT NULL,
  form_id        TEXT NOT NULL,
  ad_id          TEXT CHECK (ad_id IS NULL OR char_length(ad_id) <= 40),
  ad_name        TEXT CHECK (ad_name IS NULL OR char_length(ad_name) <= 400),
  adset_name     TEXT CHECK (adset_name IS NULL OR char_length(adset_name) <= 400),
  campaign_id    TEXT CHECK (campaign_id IS NULL OR char_length(campaign_id) <= 40),
  campaign_name  TEXT CHECK (campaign_name IS NULL OR char_length(campaign_name) <= 400),
  platform       TEXT CHECK (platform IS NULL OR char_length(platform) <= 20),
  is_organic     BOOLEAN NOT NULL DEFAULT FALSE,
  answers        JSONB NOT NULL DEFAULT '[]'::jsonb,
  name           TEXT CHECK (name IS NULL OR char_length(name) <= 200),
  phone          TEXT CHECK (phone IS NULL OR char_length(phone) <= 30),
  email          TEXT CHECK (email IS NULL OR char_length(email) <= 200),
  contact_id     UUID REFERENCES contacts(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'partial', 'no_phone', 'error', 'off')),
  message        TEXT CHECK (message IS NULL OR char_length(message) <= 500),
  via            TEXT NOT NULL DEFAULT 'webhook' CHECK (via IN ('webhook', 'poll', 'import')),
  lead_time      TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, leadgen_id)
);
CREATE INDEX IF NOT EXISTS idx_lead_ad_leads_recent ON lead_ad_leads (account_id, lead_time DESC);
CREATE INDEX IF NOT EXISTS idx_lead_ad_leads_ad ON lead_ad_leads (account_id, ad_id);
ALTER TABLE lead_ad_leads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lead_ad_leads_select ON lead_ad_leads;
CREATE POLICY lead_ad_leads_select ON lead_ad_leads FOR SELECT USING (is_account_member(account_id));
-- Written only by the server.

-- Scheduler: fetch leads the webhook missed (same token as the other schedulers).
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-lead-ads-cron';
SELECT cron.schedule(
  'metawox-lead-ads-cron',
  '*/15 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/lead-ads/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);

-- Check after running:
--   SELECT count(*) FROM pg_tables WHERE tablename IN ('lead_ad_forms', 'lead_ad_leads');  -- 2
--   SELECT count(*) FROM cron.job WHERE jobname = 'metawox-lead-ads-cron';              -- 1
--   SELECT count(*) FROM information_schema.columns WHERE table_name = 'messenger_pages' AND column_name IN ('leadgen_at', 'leadgen_error');  -- 2
