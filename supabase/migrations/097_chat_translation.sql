-- 097: Chat translation (roadmap #41)
--
-- Translations of customer messages are kept so the same message is
-- never translated (and charged) twice for the same language. The
-- detected source language also tells the composer which language to
-- reply in.

CREATE TABLE IF NOT EXISTS message_translations (
  message_id       UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  language         TEXT NOT NULL CHECK (char_length(language) BETWEEN 2 AND 8),
  source_language  TEXT CHECK (source_language IS NULL OR char_length(source_language) BETWEEN 2 AND 8),
  text             TEXT NOT NULL CHECK (char_length(text) <= 8000),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, language)
);

ALTER TABLE message_translations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS message_translations_select ON message_translations;
CREATE POLICY message_translations_select ON message_translations FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE m.id = message_translations.message_id AND is_account_member(c.account_id)
  )
);
-- Written by the server only.

-- AI usage: translations.
ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'playground', 'insight', 'follow_up', 'help', 'web_chat', 'translate'));
