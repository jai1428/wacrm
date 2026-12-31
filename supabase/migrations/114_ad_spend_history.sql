-- 114: Ad spend history and Meta's own results (roadmap #61).
--
--   * ad_spend_daily.meta_leads / meta_conversations: leads Meta counted
--     (Lead Gen forms and other lead results) and messaging conversations
--     the ad started, so form ads show cost per lead too.
--   * ad_spend_settings.history_from: the oldest day read when the whole
--     history (Meta keeps 37 months) was loaded.

ALTER TABLE ad_spend_daily ADD COLUMN IF NOT EXISTS meta_leads INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ad_spend_daily ADD COLUMN IF NOT EXISTS meta_conversations INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ad_spend_settings ADD COLUMN IF NOT EXISTS history_from DATE;

-- Check after running:
--   SELECT count(*) FROM information_schema.columns
--    WHERE (table_name = 'ad_spend_daily' AND column_name IN ('meta_leads', 'meta_conversations'))
--       OR (table_name = 'ad_spend_settings' AND column_name = 'history_from');   -- 3
