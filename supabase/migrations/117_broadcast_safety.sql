-- ============================================================
-- 117: Broadcast safety (roadmap #63)
-- ============================================================
-- A broadcast can now pause itself while sending when something would
-- hurt the number: Meta throttling it for spam, a low quality rating on
-- the number or the template, too many people opting out, or too many
-- failures. Owners and admins get a notification; Resume carries on.
-- * broadcasts.status gains 'paused', with when, why and the numbers
--   behind it, and the counts at the last resume (so only what happens
--   after a resume counts towards the next pause).
-- * The number's quality rating is cached on the broadcast (read from
--   Meta at most every few minutes while it sends).
-- * notifications.type gains 'broadcast_paused'.
-- Safe to run more than once.

ALTER TABLE broadcasts DROP CONSTRAINT IF EXISTS broadcasts_status_check;
ALTER TABLE broadcasts ADD CONSTRAINT broadcasts_status_check
  CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'failed', 'paused'));

ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS pause_reason TEXT;
ALTER TABLE broadcasts DROP CONSTRAINT IF EXISTS broadcasts_pause_reason_check;
ALTER TABLE broadcasts ADD CONSTRAINT broadcasts_pause_reason_check
  CHECK (pause_reason IS NULL OR pause_reason IN ('meta_limit', 'quality', 'template_quality', 'opt_outs', 'failures'));
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS pause_detail JSONB;
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS safety_baseline JSONB;
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS resumed_at TIMESTAMPTZ;
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS number_quality TEXT;
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS number_quality_at TIMESTAMPTZ;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request', 'broadcast_paused'));

-- Check:
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'broadcasts' AND column_name IN ('paused_at','pause_reason','pause_detail','safety_baseline','resumed_at','number_quality','number_quality_at');
