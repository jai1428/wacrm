-- 101: Instagram channel, part 2 (roadmap #35).
--
-- Two switches per connected Instagram account, both on by default:
--   * ai_replies   — the AI agent may answer Instagram DMs (when AI
--                    auto-reply is on for the workspace).
--   * automations  — Flows and automations run on Instagram DMs.
-- Safe to run before the code that reads them.

ALTER TABLE instagram_accounts ADD COLUMN IF NOT EXISTS ai_replies BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE instagram_accounts ADD COLUMN IF NOT EXISTS automations BOOLEAN NOT NULL DEFAULT TRUE;

-- Check after running:
--   SELECT count(*) FROM information_schema.columns
--    WHERE table_name = 'instagram_accounts' AND column_name IN ('ai_replies', 'automations'); -- 2
