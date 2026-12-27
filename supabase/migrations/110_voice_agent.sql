-- 110: Voice AI agent, phase 1 (roadmap #34A): the AI answers WhatsApp
-- calls nobody picks up (or every call), using the workspace's own
-- OpenAI key. Audio flows between WhatsApp and OpenAI directly; Metawox
-- only passes the call setup (SDP) across.
--
--   voice_agent_settings   one row per workspace. Server only (no RLS
--                          policies): the key is encrypted and never sent
--                          to browsers.
--   whatsapp_calls.ai_*    which calls the AI answered, its session id at
--                          the provider, and the last error.

CREATE TABLE IF NOT EXISTS voice_agent_settings (
  account_id          UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  enabled             BOOLEAN NOT NULL DEFAULT false,
  provider            TEXT NOT NULL DEFAULT 'openai' CHECK (provider IN ('openai')),
  api_key             TEXT,
  model               TEXT NOT NULL DEFAULT 'gpt-realtime-2.1',
  voice               TEXT NOT NULL DEFAULT 'marin',
  answer_mode         TEXT NOT NULL DEFAULT 'unanswered' CHECK (answer_mode IN ('unanswered', 'always')),
  ring_seconds        INTEGER NOT NULL DEFAULT 20 CHECK (ring_seconds BETWEEN 5 AND 40),
  greeting            TEXT,
  instructions        TEXT,
  updated_by          UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE voice_agent_settings ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON voice_agent_settings;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON voice_agent_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE whatsapp_calls ADD COLUMN IF NOT EXISTS ai_handled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE whatsapp_calls ADD COLUMN IF NOT EXISTS ai_session_id TEXT;
ALTER TABLE whatsapp_calls ADD COLUMN IF NOT EXISTS ai_error TEXT;

-- Check:
--   SELECT count(*) FROM pg_tables WHERE tablename = 'voice_agent_settings'; -- 1
--   SELECT count(*) FROM information_schema.columns
--    WHERE table_name = 'whatsapp_calls' AND column_name IN ('ai_handled', 'ai_session_id', 'ai_error'); -- 3
