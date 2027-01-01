-- ============================================================
-- 119: AI log records connection tests (roadmap #80)
-- ============================================================
-- The Test key button and the check when an AI setup is saved make one
-- tiny call to the AI provider. They are now logged too, as
-- 'setup_check'. Safe to run more than once.

ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'suggest', 'brief', 'playground', 'insight', 'follow_up',
                  'help', 'web_chat', 'translate', 'intent', 'knowledge', 'voice', 'setup_check'));

-- Check after running (expect 1):
-- SELECT count(*) FROM pg_constraint WHERE conname = 'ai_usage_log_mode_check'
--   AND pg_get_constraintdef(oid) LIKE '%setup_check%';
