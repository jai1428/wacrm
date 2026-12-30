-- 113: Ad spend and return on ad spend (roadmap #61).
--
-- Click-to-WhatsApp ads tracking (#23) already knows which ad brought each
-- chat, the deals it won and sends sales to Meta's Conversions API. This
-- adds the other side: what each ad cost, read from Meta's Marketing API
-- (ads_read), so the Ads page can show cost per lead, cost per sale and
-- return on ad spend by ad, ad set and campaign.
--
--   * ad_spend_settings: the workspace's ad account. Uses the WhatsApp
--     connection's access unless an admin saved a separate one (encrypted).
--     Server-only (no policies): read and written through /api/ads/spend.
--   * ad_spend_daily: spend, impressions and clicks per ad per day, with
--     ad set and campaign names. Members can read it for the report.
--   * Scheduler: /api/ads/spend/cron every 3 hours (last 3 days again,
--     since Meta keeps adjusting recent spend).

CREATE TABLE IF NOT EXISTS ad_spend_settings (
  account_id      UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  ad_account_id   TEXT NOT NULL CHECK (ad_account_id ~ '^[0-9]{5,25}$'),
  own_access      TEXT,
  account_name    TEXT CHECK (account_name IS NULL OR char_length(account_name) <= 200),
  currency        TEXT CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  timezone        TEXT CHECK (timezone IS NULL OR char_length(timezone) <= 64),
  connected_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_synced_at  TIMESTAMPTZ,
  last_error      TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  updated_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE ad_spend_settings ENABLE ROW LEVEL SECURITY;
-- No policies: the server reads and writes it.

CREATE TABLE IF NOT EXISTS ad_spend_daily (
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day            DATE NOT NULL,
  ad_id          TEXT NOT NULL CHECK (ad_id ~ '^[0-9]{3,40}$'),
  ad_name        TEXT CHECK (ad_name IS NULL OR char_length(ad_name) <= 400),
  adset_id       TEXT CHECK (adset_id IS NULL OR char_length(adset_id) <= 40),
  adset_name     TEXT CHECK (adset_name IS NULL OR char_length(adset_name) <= 400),
  campaign_id    TEXT CHECK (campaign_id IS NULL OR char_length(campaign_id) <= 40),
  campaign_name  TEXT CHECK (campaign_name IS NULL OR char_length(campaign_name) <= 400),
  spend          NUMERIC(14,2) NOT NULL DEFAULT 0,
  impressions    BIGINT NOT NULL DEFAULT 0,
  clicks         BIGINT NOT NULL DEFAULT 0,
  currency       TEXT CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  synced_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, ad_id, day)
);
CREATE INDEX IF NOT EXISTS idx_ad_spend_daily_day ON ad_spend_daily (account_id, day DESC);
ALTER TABLE ad_spend_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ad_spend_daily_select ON ad_spend_daily;
CREATE POLICY ad_spend_daily_select ON ad_spend_daily FOR SELECT USING (is_account_member(account_id));
-- Written only by the server.

-- Scheduler (same token as the other Metawox schedulers).
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-ad-spend-cron';
SELECT cron.schedule(
  'metawox-ad-spend-cron',
  '17 */3 * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/ads/spend/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);

-- Check after running:
--   SELECT count(*) FROM pg_tables WHERE tablename IN ('ad_spend_settings', 'ad_spend_daily');  -- 2
--   SELECT count(*) FROM cron.job WHERE jobname = 'metawox-ad-spend-cron';                     -- 1
