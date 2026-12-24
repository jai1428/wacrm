-- 088: Click-to-WhatsApp ads tracking (roadmap #23)
--
-- * ad_clicks: every tap on a click-to-WhatsApp ad that opened a chat
--   (Meta attaches a `referral` to the first message after each tap).
--   contacts.referral_source keeps only the FIRST ad; this keeps them all.
-- * ad_report(): clicks, leads, conversions and won deal value per ad.
-- * Conversions API: when a lead that came from an ad is qualified or a
--   deal is won, an event is queued and sent to Meta (ad_conversion_*),
--   so Meta can optimise ads for real customers. Off until an admin
--   connects it.

-- ------------------------------------------------------------
-- Ad clicks
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ad_clicks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id      UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  source_type     TEXT CHECK (source_type IS NULL OR char_length(source_type) <= 32),
  source_id       TEXT CHECK (source_id IS NULL OR char_length(source_id) <= 128),
  headline        TEXT CHECK (headline IS NULL OR char_length(headline) <= 500),
  body            TEXT CHECK (body IS NULL OR char_length(body) <= 2000),
  source_url      TEXT CHECK (source_url IS NULL OR char_length(source_url) <= 2048),
  media_type      TEXT CHECK (media_type IS NULL OR char_length(media_type) <= 32),
  thumbnail_url   TEXT CHECK (thumbnail_url IS NULL OR char_length(thumbnail_url) <= 2048),
  ctwa_clid       TEXT CHECK (ctwa_clid IS NULL OR char_length(ctwa_clid) <= 512),
  is_new_contact  BOOLEAN NOT NULL DEFAULT FALSE,
  clicked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ad_clicks_clid ON ad_clicks(account_id, ctwa_clid) WHERE ctwa_clid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ad_clicks_account ON ad_clicks(account_id, clicked_at DESC);
CREATE INDEX IF NOT EXISTS idx_ad_clicks_contact ON ad_clicks(contact_id, clicked_at DESC);

ALTER TABLE ad_clicks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ad_clicks_select ON ad_clicks;
CREATE POLICY ad_clicks_select ON ad_clicks FOR SELECT USING (is_account_member(account_id));
-- Written only by the WhatsApp webhook (service role).

-- Backfill from the first-ad record each contact already has.
INSERT INTO ad_clicks (account_id, contact_id, source_type, source_id, headline, body, source_url,
                       media_type, thumbnail_url, ctwa_clid, is_new_contact, clicked_at)
SELECT c.account_id, c.id,
       left(c.referral_source ->> 'source_type', 32),
       left(c.referral_source ->> 'source_id', 128),
       left(c.referral_source ->> 'headline', 500),
       left(c.referral_source ->> 'body', 2000),
       left(c.referral_source ->> 'source_url', 2048),
       left(c.referral_source ->> 'media_type', 32),
       left(coalesce(c.referral_source ->> 'thumbnail_url', c.referral_source ->> 'image_url'), 2048),
       left(c.referral_source ->> 'ctwa_clid', 512),
       TRUE,
       coalesce(c.referral_received_at, c.created_at)
  FROM contacts c
 WHERE c.referral_source IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM ad_clicks a WHERE a.contact_id = c.id)
ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------
-- Report: one row per ad
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ad_report(p_since TIMESTAMPTZ)
RETURNS TABLE (
  ad_key TEXT, source_id TEXT, headline TEXT, source_url TEXT, thumbnail_url TEXT, media_type TEXT,
  clicks BIGINT, leads BIGINT, new_contacts BIGINT, converted BIGINT, won_deals BIGINT,
  won_value NUMERIC, first_click TIMESTAMPTZ, last_click TIMESTAMPTZ
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH clicks AS (
    SELECT a.*, coalesce(nullif(a.source_id, ''), nullif(a.headline, ''), 'unknown') AS k
      FROM ad_clicks a
     WHERE a.clicked_at >= p_since
  ),
  per_contact AS (
    -- each contact once per ad, from its first click in the period
    SELECT k, contact_id, min(clicked_at) AS first_at, bool_or(is_new_contact) AS is_new
      FROM clicks GROUP BY k, contact_id
  ),
  outcome AS (
    SELECT p.k, p.contact_id, p.is_new,
           EXISTS (SELECT 1 FROM contacts c JOIN lead_dispositions d ON d.id = c.disposition_id
                    WHERE c.id = p.contact_id AND lower(d.label) = 'converted') AS is_converted,
           (SELECT count(*) FROM deals dl
             WHERE dl.contact_id = p.contact_id AND dl.status = 'won' AND dl.closed_at >= p.first_at) AS deals_won,
           (SELECT coalesce(sum(dl.value), 0) FROM deals dl
             WHERE dl.contact_id = p.contact_id AND dl.status = 'won' AND dl.closed_at >= p.first_at) AS value_won
      FROM per_contact p
  )
  SELECT c.k AS ad_key,
         max(c.source_id) AS source_id,
         (array_agg(c.headline ORDER BY c.clicked_at DESC) FILTER (WHERE c.headline IS NOT NULL))[1] AS headline,
         (array_agg(c.source_url ORDER BY c.clicked_at DESC) FILTER (WHERE c.source_url IS NOT NULL))[1] AS source_url,
         (array_agg(c.thumbnail_url ORDER BY c.clicked_at DESC) FILTER (WHERE c.thumbnail_url IS NOT NULL))[1] AS thumbnail_url,
         max(c.media_type) AS media_type,
         count(*) AS clicks,
         (SELECT count(*) FROM outcome o WHERE o.k = c.k) AS leads,
         (SELECT count(*) FROM outcome o WHERE o.k = c.k AND o.is_new) AS new_contacts,
         (SELECT count(*) FROM outcome o WHERE o.k = c.k AND (o.is_converted OR o.deals_won > 0)) AS converted,
         (SELECT coalesce(sum(o.deals_won), 0) FROM outcome o WHERE o.k = c.k)::BIGINT AS won_deals,
         (SELECT coalesce(sum(o.value_won), 0) FROM outcome o WHERE o.k = c.k) AS won_value,
         min(c.clicked_at) AS first_click,
         max(c.clicked_at) AS last_click
    FROM clicks c
   GROUP BY c.k
   ORDER BY count(*) DESC
   LIMIT 200
$$;
REVOKE ALL ON FUNCTION public.ad_report(TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_report(TIMESTAMPTZ) TO authenticated;

-- ------------------------------------------------------------
-- Conversions API: settings and event queue
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ad_conversion_settings (
  account_id               UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  enabled                  BOOLEAN NOT NULL DEFAULT FALSE,
  dataset_id               TEXT CHECK (dataset_id IS NULL OR dataset_id ~ '^[0-9]{5,30}$'),
  qualified_disposition_ids UUID[] NOT NULL DEFAULT '{}',
  send_purchase            BOOLEAN NOT NULL DEFAULT TRUE,
  last_error               TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  last_sent_at             TIMESTAMPTZ,
  updated_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ad_conversion_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ad_conversion_settings_select ON ad_conversion_settings;
DROP POLICY IF EXISTS ad_conversion_settings_insert ON ad_conversion_settings;
DROP POLICY IF EXISTS ad_conversion_settings_update ON ad_conversion_settings;
CREATE POLICY ad_conversion_settings_select ON ad_conversion_settings FOR SELECT USING (is_account_member(account_id));
CREATE POLICY ad_conversion_settings_insert ON ad_conversion_settings FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'::account_role_enum));
CREATE POLICY ad_conversion_settings_update ON ad_conversion_settings FOR UPDATE USING (is_account_member(account_id, 'admin'::account_role_enum));

CREATE TABLE IF NOT EXISTS ad_conversion_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id  UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  ad_click_id UUID NOT NULL REFERENCES ad_clicks(id) ON DELETE CASCADE,
  deal_id     UUID REFERENCES deals(id) ON DELETE SET NULL,
  event_name  TEXT NOT NULL CHECK (event_name IN ('QualifiedLead', 'Purchase')),
  value       NUMERIC(12,2),
  currency    TEXT CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  event_time  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  sent_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One qualified-lead event per contact, one purchase per won deal.
CREATE UNIQUE INDEX IF NOT EXISTS uq_ad_conv_qualified ON ad_conversion_events(contact_id) WHERE event_name = 'QualifiedLead';
CREATE UNIQUE INDEX IF NOT EXISTS uq_ad_conv_purchase ON ad_conversion_events(deal_id) WHERE event_name = 'Purchase' AND deal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ad_conv_pending ON ad_conversion_events(created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_ad_conv_account ON ad_conversion_events(account_id, created_at DESC);

ALTER TABLE ad_conversion_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ad_conversion_events_select ON ad_conversion_events;
CREATE POLICY ad_conversion_events_select ON ad_conversion_events FOR SELECT USING (is_account_member(account_id));

-- The latest ad click with a click id in the last 28 days, if any.
CREATE OR REPLACE FUNCTION public.recent_ad_click(p_contact_id UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM ad_clicks
   WHERE contact_id = p_contact_id AND ctwa_clid IS NOT NULL
     AND clicked_at >= NOW() - INTERVAL '28 days'
   ORDER BY clicked_at DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.recent_ad_click(UUID) FROM PUBLIC, anon, authenticated;

-- Lead marked with a "qualified" disposition → QualifiedLead.
CREATE OR REPLACE FUNCTION public.queue_ad_qualified_lead()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_click UUID;
BEGIN
  IF NEW.disposition_id IS NULL OR NEW.disposition_id IS NOT DISTINCT FROM OLD.disposition_id THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ad_conversion_settings s
                  WHERE s.account_id = NEW.account_id AND s.enabled
                    AND NEW.disposition_id = ANY (s.qualified_disposition_ids)) THEN
    RETURN NEW;
  END IF;
  v_click := recent_ad_click(NEW.id);
  IF v_click IS NOT NULL THEN
    INSERT INTO ad_conversion_events (account_id, contact_id, ad_click_id, event_name)
    VALUES (NEW.account_id, NEW.id, v_click, 'QualifiedLead')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_contacts_ad_qualified ON contacts;
CREATE TRIGGER trg_contacts_ad_qualified
  AFTER UPDATE OF disposition_id ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.queue_ad_qualified_lead();

-- Deal won → Purchase with the deal's value.
CREATE OR REPLACE FUNCTION public.queue_ad_purchase()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_click UUID;
  v_currency TEXT;
BEGIN
  IF NEW.status IS DISTINCT FROM 'won' OR (TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM 'won') THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM ad_conversion_settings s
                  WHERE s.account_id = NEW.account_id AND s.enabled AND s.send_purchase) THEN
    RETURN NEW;
  END IF;
  v_click := recent_ad_click(NEW.contact_id);
  IF v_click IS NOT NULL THEN
    v_currency := upper(coalesce(nullif(btrim(NEW.currency), ''), 'INR'));
    IF v_currency !~ '^[A-Z]{3}$' THEN v_currency := 'INR'; END IF;
    INSERT INTO ad_conversion_events (account_id, contact_id, ad_click_id, deal_id, event_name, value, currency)
    VALUES (NEW.account_id, NEW.contact_id, v_click, NEW.id, 'Purchase', NEW.value, v_currency)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_deals_ad_purchase ON deals;
CREATE TRIGGER trg_deals_ad_purchase
  AFTER INSERT OR UPDATE OF status ON deals
  FOR EACH ROW EXECUTE FUNCTION public.queue_ad_purchase();

REVOKE ALL ON FUNCTION public.queue_ad_qualified_lead() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.queue_ad_purchase() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Sender schedule (same token as the other Metawox schedulers)
-- ------------------------------------------------------------
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-ad-conversions-cron';
SELECT cron.schedule(
  'metawox-ad-conversions-cron',
  '*/5 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/ads/conversions/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
