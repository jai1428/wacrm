-- 095: Website chat agent (roadmap #36)
--
-- A chat box on the customer's website. Visitors ask questions and the
-- workspace's AI answers from its knowledge base. When a person is
-- needed, or the visitor wants it, the chat hands over to WhatsApp: the
-- visitor leaves their number (a contact is created with the chat as a
-- note) and can continue on WhatsApp with one tap.

CREATE TABLE IF NOT EXISTS web_chat_settings (
  account_id      UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  -- Public id used in the embed code; not secret, can be changed.
  public_id       TEXT NOT NULL UNIQUE DEFAULT left(replace(gen_random_uuid()::text, '-', ''), 24) CHECK (public_id ~ '^[0-9a-f]{24}$'),
  enabled         BOOLEAN NOT NULL DEFAULT FALSE,
  use_ai          BOOLEAN NOT NULL DEFAULT TRUE,
  title           TEXT NOT NULL DEFAULT 'Chat with us' CHECK (char_length(title) BETWEEN 1 AND 60),
  greeting        TEXT NOT NULL DEFAULT 'Hi! How can we help you today?' CHECK (char_length(greeting) BETWEEN 1 AND 300),
  color           TEXT NOT NULL DEFAULT '#1f9d55' CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  position        TEXT NOT NULL DEFAULT 'right' CHECK (position IN ('right', 'left')),
  whatsapp_phone  TEXT CHECK (whatsapp_phone IS NULL OR whatsapp_phone ~ '^[0-9]{8,15}$'),
  -- Ask for name and number: at the start, only when handing over, or never.
  ask_details     TEXT NOT NULL DEFAULT 'handover' CHECK (ask_details IN ('start', 'handover', 'never')),
  -- Sites allowed to show the chat (empty = any site).
  allowed_domains TEXT[] NOT NULL DEFAULT '{}',
  max_ai_replies  INTEGER NOT NULL DEFAULT 15 CHECK (max_ai_replies BETWEEN 1 AND 50),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE web_chat_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS web_chat_settings_select ON web_chat_settings;
CREATE POLICY web_chat_settings_select ON web_chat_settings FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS web_chat_settings_insert ON web_chat_settings;
CREATE POLICY web_chat_settings_insert ON web_chat_settings FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'::account_role_enum));
DROP POLICY IF EXISTS web_chat_settings_update ON web_chat_settings;
CREATE POLICY web_chat_settings_update ON web_chat_settings FOR UPDATE
  USING (is_account_member(account_id, 'admin'::account_role_enum))
  WITH CHECK (is_account_member(account_id, 'admin'::account_role_enum));

-- One website conversation. Messages are kept as a short JSON list.
CREATE TABLE IF NOT EXISTS web_chat_sessions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  visitor_id     TEXT NOT NULL CHECK (visitor_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  page_url       TEXT CHECK (page_url IS NULL OR char_length(page_url) <= 500),
  messages       JSONB NOT NULL DEFAULT '[]',
  message_count  INTEGER NOT NULL DEFAULT 0,
  ai_replies     INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'handover', 'lead')),
  visitor_name   TEXT CHECK (visitor_name IS NULL OR char_length(visitor_name) <= 120),
  contact_id     UUID REFERENCES contacts(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_web_chat_sessions_account ON web_chat_sessions(account_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_web_chat_sessions_visitor ON web_chat_sessions(account_id, visitor_id, updated_at DESC);

ALTER TABLE web_chat_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS web_chat_sessions_select ON web_chat_sessions;
CREATE POLICY web_chat_sessions_select ON web_chat_sessions FOR SELECT USING (is_account_member(account_id));
-- Written by the server only.

-- Old website chats are removed after 90 days.
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-web-chat-cleanup';
SELECT cron.schedule(
  'metawox-web-chat-cleanup',
  '17 3 * * *',
  $$ DELETE FROM public.web_chat_sessions WHERE updated_at < NOW() - INTERVAL '90 days' $$
);

-- AI usage: website chat replies.
ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'playground', 'insight', 'follow_up', 'help', 'web_chat'));
