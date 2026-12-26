-- 103: WhatsApp Calling (roadmap #33).
--
-- One row per WhatsApp voice call, incoming or outgoing. The agent's
-- browser is the call's audio end (WebRTC): the server stores Meta's
-- session description (SDP) here, and browsers in the workspace see new
-- and changed rows through Supabase Realtime to ring, answer and connect.
--
-- Members can read their workspace's calls (Realtime needs it); only the
-- server writes.

CREATE TABLE IF NOT EXISTS whatsapp_calls (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id       UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  call_id          TEXT NOT NULL UNIQUE,
  direction        TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  status           TEXT NOT NULL DEFAULT 'ringing'
                   CHECK (status IN ('ringing', 'connecting', 'in_progress', 'completed', 'missed', 'rejected', 'failed')),
  contact_id       UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id  UUID REFERENCES conversations(id) ON DELETE SET NULL,
  customer_number  TEXT,
  customer_name    TEXT,
  offer_sdp        TEXT,
  answer_sdp       TEXT,
  agent_id         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  started_at       TIMESTAMPTZ,
  ended_at         TIMESTAMPTZ,
  duration_sec     INTEGER,
  error            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_calls_account
  ON whatsapp_calls (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_calls_contact
  ON whatsapp_calls (contact_id, created_at DESC);

ALTER TABLE whatsapp_calls ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS whatsapp_calls_select ON whatsapp_calls;
CREATE POLICY whatsapp_calls_select ON whatsapp_calls
  FOR SELECT USING (is_account_member(account_id));

DROP TRIGGER IF EXISTS set_updated_at ON whatsapp_calls;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON whatsapp_calls
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'whatsapp_calls'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE whatsapp_calls;
  END IF;
END $$;

-- Check after running:
--   SELECT count(*) FROM pg_tables WHERE tablename = 'whatsapp_calls';                                        -- 1
--   SELECT count(*) FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'whatsapp_calls'; -- 1
