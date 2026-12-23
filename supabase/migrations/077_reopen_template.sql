-- 077: one-click "Reopen chat" after WhatsApp's 24-hour window closes.
-- The workspace picks one approved template; the inbox sends it with the
-- customer's first name so the chat can continue once they reply.

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS reopen_template_name TEXT;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS reopen_template_language TEXT;
