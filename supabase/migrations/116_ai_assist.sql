-- ============================================================
-- 116: AI sales assistant in the inbox (roadmap #62)
-- ============================================================
-- * conversation_briefs: the latest AI read of an open chat — intent,
--   sentiment, lead score, a short summary and the next step — so a
--   teammate who picks a chat up can catch up at a glance. One row per
--   chat, replaced when someone asks again.
-- * ai_features.auto_brief: brief long chats automatically when a
--   teammate opens them (off by default; charged from the AI wallet).
-- Suggested replies are logged and charged as 'draft', briefs as 'insight'.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS conversation_briefs (
  conversation_id UUID PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  intent          TEXT NOT NULL CHECK (char_length(intent) <= 40),
  sentiment       TEXT NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  score           SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 100),
  summary         JSONB NOT NULL DEFAULT '[]'::jsonb,
  next_step       TEXT CHECK (next_step IS NULL OR char_length(next_step) <= 300),
  language        TEXT CHECK (language IS NULL OR char_length(language) <= 40),
  messages_read   INTEGER NOT NULL DEFAULT 0,
  through_at      TIMESTAMPTZ,
  created_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_conversation_briefs_account ON conversation_briefs(account_id, created_at DESC);
ALTER TABLE conversation_briefs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS conversation_briefs_select ON conversation_briefs;
CREATE POLICY conversation_briefs_select ON conversation_briefs FOR SELECT USING (is_account_member(account_id));
-- Written by the server (service role) only.

ALTER TABLE ai_features ADD COLUMN IF NOT EXISTS auto_brief BOOLEAN NOT NULL DEFAULT FALSE;

-- Check:
-- SELECT count(*) FROM information_schema.tables WHERE table_name = 'conversation_briefs';
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_features' AND column_name = 'auto_brief';
