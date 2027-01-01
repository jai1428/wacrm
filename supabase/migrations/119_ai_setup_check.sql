-- ============================================================
-- 119: Own AI keys need the platform's permission; connection tests
--      are logged (roadmap #80)
-- ============================================================
-- * Workspaces use Metawox AI (paid from the AI wallet) by default. Using
--   their own OpenAI / Anthropic key (also the knowledge-search key and the
--   voice agent's key) now needs the platform admin to allow it for that
--   workspace: ai_controls.own_keys_allowed, off by default.
-- * Workspaces that already use an own key keep working: they are allowed
--   automatically. The platform admin can turn it off later.
-- * The Test key button and the check when an AI setup is saved are logged
--   in the AI log as 'setup_check'.
-- Safe to run more than once.

ALTER TABLE ai_controls ADD COLUMN IF NOT EXISTS own_keys_allowed BOOLEAN NOT NULL DEFAULT FALSE;

-- Keep today's own-key workspaces working.
INSERT INTO ai_controls (account_id, own_keys_allowed)
SELECT DISTINCT account_id, TRUE FROM (
  SELECT account_id FROM ai_configs
   WHERE provider <> 'metawox' AND COALESCE(api_key, '') <> ''
  UNION
  SELECT account_id FROM voice_agent_settings WHERE api_key IS NOT NULL
) own
ON CONFLICT (account_id) DO UPDATE SET own_keys_allowed = TRUE;

ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'suggest', 'brief', 'playground', 'insight', 'follow_up',
                  'help', 'web_chat', 'translate', 'intent', 'knowledge', 'voice', 'setup_check'));

-- Check after running (expect 1, 1, and the number of own-key workspaces):
-- SELECT
--   (SELECT count(*) FROM information_schema.columns WHERE table_name = 'ai_controls' AND column_name = 'own_keys_allowed'),
--   (SELECT count(*) FROM pg_constraint WHERE conname = 'ai_usage_log_mode_check' AND pg_get_constraintdef(oid) LIKE '%setup_check%'),
--   (SELECT count(*) FROM ai_controls WHERE own_keys_allowed);
