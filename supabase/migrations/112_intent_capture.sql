-- 112: Intent Capture (roadmap #60).
--
--   * ai_features.intent_capture_enabled: AI tags each new Instagram and
--     Facebook comment with what the person wants (buy, price, info,
--     support, complaint, praise, spam, other). Off by default; paid from
--     the AI wallet when the workspace uses Metawox AI.
--   * ai_features.intent_wa_phone / intent_wa_message: the WhatsApp number
--     and first message used for {whatsapp_link} in comment replies.
--   * instagram_comment_rules.match_type / intents: a rule can fire on
--     the AI's intent instead of keywords.
--   * social_handoffs: one row per {whatsapp_link} sent, with a short code
--     that rides along in the WhatsApp message the person sends. When it
--     arrives, the WhatsApp lead is credited to that post and comment.
--   * contacts.lead_comment_id + lead sources 'instagram_comment' and
--     'facebook_comment'.

-- ------------------------------------------------------------
-- Switches and WhatsApp link settings
-- ------------------------------------------------------------
ALTER TABLE ai_features ADD COLUMN IF NOT EXISTS intent_capture_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ai_features ADD COLUMN IF NOT EXISTS intent_wa_phone TEXT
  CHECK (intent_wa_phone IS NULL OR intent_wa_phone ~ '^[0-9]{8,15}$');
ALTER TABLE ai_features ADD COLUMN IF NOT EXISTS intent_wa_message TEXT
  CHECK (intent_wa_message IS NULL OR char_length(intent_wa_message) <= 200);

-- ------------------------------------------------------------
-- Intent on comments, intent rules
-- ------------------------------------------------------------
ALTER TABLE instagram_comments ADD COLUMN IF NOT EXISTS intent TEXT
  CHECK (intent IS NULL OR intent IN ('buy', 'price', 'info', 'support', 'complaint', 'praise', 'spam', 'other'));
ALTER TABLE instagram_comments ADD COLUMN IF NOT EXISTS intent_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_instagram_comments_intent
  ON instagram_comments (account_id, intent, created_at DESC) WHERE intent IS NOT NULL;

ALTER TABLE instagram_comment_rules ADD COLUMN IF NOT EXISTS match_type TEXT NOT NULL DEFAULT 'keywords'
  CHECK (match_type IN ('keywords', 'intent'));
ALTER TABLE instagram_comment_rules ADD COLUMN IF NOT EXISTS intents TEXT[] NOT NULL DEFAULT '{}';

-- ------------------------------------------------------------
-- Comment -> WhatsApp hand-offs
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS social_handoffs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  code                TEXT NOT NULL CHECK (code ~ '^[A-Z0-9]{6}$'),
  comment_id          UUID REFERENCES instagram_comments(id) ON DELETE CASCADE,
  channel             TEXT NOT NULL DEFAULT 'instagram' CHECK (channel IN ('instagram', 'facebook')),
  media_id            TEXT,
  intent              TEXT,
  whatsapp_contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  matched_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, code)
);
CREATE INDEX IF NOT EXISTS idx_social_handoffs_comment ON social_handoffs (comment_id);
CREATE INDEX IF NOT EXISTS idx_social_handoffs_media ON social_handoffs (account_id, channel, media_id);
ALTER TABLE social_handoffs ENABLE ROW LEVEL SECURITY;
-- Read and written by the server only (no policies).

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lead_comment_id UUID REFERENCES instagram_comments(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_lead_comment ON contacts (lead_comment_id) WHERE lead_comment_id IS NOT NULL;

-- When a WhatsApp message carries "(Ref ABC123)", mark the hand-off as
-- matched and, for a new WhatsApp lead, credit it to the post.
CREATE OR REPLACE FUNCTION messages_social_handoff() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code    TEXT;
  v_contact contacts%ROWTYPE;
  v_handoff social_handoffs%ROWTYPE;
  v_caption TEXT;
BEGIN
  IF NEW.sender_type <> 'customer' OR NEW.content_text IS NULL OR NEW.content_text !~* '\(ref[: ]*[a-z0-9]{6}\)' THEN
    RETURN NEW;
  END IF;
  v_code := upper((regexp_match(NEW.content_text, '\(ref[: ]*([a-z0-9]{6})\)', 'i'))[1]);
  SELECT c.* INTO v_contact
    FROM conversations cv JOIN contacts c ON c.id = cv.contact_id
   WHERE cv.id = NEW.conversation_id;
  IF v_contact.id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT h.* INTO v_handoff FROM social_handoffs h
   WHERE h.account_id = v_contact.account_id AND h.code = v_code;
  IF v_handoff.id IS NULL THEN
    RETURN NEW;
  END IF;
  IF v_handoff.whatsapp_contact_id IS NULL THEN
    UPDATE social_handoffs SET whatsapp_contact_id = v_contact.id, matched_at = NOW() WHERE id = v_handoff.id;
  END IF;
  -- Only a new WhatsApp lead takes the post as its source; ads, links and
  -- older contacts keep theirs.
  IF v_contact.lead_comment_id IS NULL
     AND v_contact.lead_source IS NOT DISTINCT FROM 'whatsapp'
     AND v_contact.created_at >= NOW() - INTERVAL '1 day' THEN
    SELECT left(coalesce(media_caption, ''), 80) INTO v_caption FROM instagram_comments WHERE id = v_handoff.comment_id;
    UPDATE contacts
       SET lead_source = v_handoff.channel || '_comment', lead_comment_id = v_handoff.comment_id
     WHERE id = v_contact.id;
    PERFORM log_contact_event(v_contact.account_id, v_contact.id, 'social_comment',
      jsonb_build_object('channel', v_handoff.channel, 'post', coalesce(v_caption, ''), 'intent', coalesce(v_handoff.intent, '')));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_messages_social_handoff ON messages;
CREATE TRIGGER trg_messages_social_handoff
  AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION messages_social_handoff();

-- ------------------------------------------------------------
-- AI usage: intent tagging
-- ------------------------------------------------------------
ALTER TABLE ai_usage_log DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check;
ALTER TABLE ai_usage_log ADD CONSTRAINT ai_usage_log_mode_check
  CHECK (mode IN ('auto_reply', 'draft', 'playground', 'insight', 'follow_up', 'help', 'web_chat', 'translate', 'intent'));

-- Check after running:
--   SELECT count(*) FROM information_schema.columns
--    WHERE (table_name = 'ai_features' AND column_name IN ('intent_capture_enabled', 'intent_wa_phone', 'intent_wa_message'))
--       OR (table_name = 'instagram_comments' AND column_name IN ('intent', 'intent_at'))
--       OR (table_name = 'instagram_comment_rules' AND column_name IN ('match_type', 'intents'))
--       OR (table_name = 'contacts' AND column_name = 'lead_comment_id');   -- 8
--   SELECT count(*) FROM pg_tables WHERE tablename = 'social_handoffs';    -- 1
--   SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_messages_social_handoff'; -- 1
