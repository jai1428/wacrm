-- 109: Number tools (roadmap #39) — blocked WhatsApp contacts.
--
-- contacts.wa_blocked_at / wa_blocked_by: set when a teammate blocks the
-- customer on the WhatsApp number (or tries to, outside Meta's 24-hour
-- window). Blocked contacts are left out of WhatsApp broadcasts.

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS wa_blocked_at TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS wa_blocked_by UUID;

CREATE INDEX IF NOT EXISTS idx_contacts_account_wa_blocked
  ON contacts (account_id, wa_blocked_at DESC)
  WHERE wa_blocked_at IS NOT NULL;

-- Check:
--   SELECT count(*) FROM information_schema.columns
--    WHERE table_name = 'contacts' AND column_name IN ('wa_blocked_at', 'wa_blocked_by'); -- 2
