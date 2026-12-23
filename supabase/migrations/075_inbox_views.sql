-- 075: inbox views - pinned chats, @mentions in notes, saved views.

-- ------------------------------------------------------------
-- Pinned conversations (each teammate pins for themselves)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conversation_pins (
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  account_id      UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, conversation_id)
);

ALTER TABLE conversation_pins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS conversation_pins_own ON conversation_pins;
CREATE POLICY conversation_pins_own ON conversation_pins FOR ALL
  USING (user_id = auth.uid() AND is_account_member(account_id))
  WITH CHECK (
    user_id = auth.uid()
    AND is_account_member(account_id)
    AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id AND c.account_id = conversation_pins.account_id)
  );

-- ------------------------------------------------------------
-- Saved inbox views (each teammate saves their own)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inbox_views (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  config      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inbox_views_user ON inbox_views(user_id, created_at);

ALTER TABLE inbox_views ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inbox_views_own ON inbox_views;
CREATE POLICY inbox_views_own ON inbox_views FOR ALL
  USING (user_id = auth.uid() AND is_account_member(account_id))
  WITH CHECK (user_id = auth.uid() AND is_account_member(account_id));

-- ------------------------------------------------------------
-- @mentions in contact notes
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention'));

CREATE INDEX IF NOT EXISTS idx_notifications_mentions
  ON notifications(user_id, created_at DESC)
  WHERE type = 'mention';

-- Notifies teammates named in a note. Only members of the same
-- workspace are notified, never the writer, and the caller must be
-- able to work in that workspace. Returns how many were notified.
CREATE OR REPLACE FUNCTION notify_mentions(
  p_contact_id      UUID,
  p_conversation_id UUID,
  p_user_ids        UUID[],
  p_note            TEXT
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller   UUID := auth.uid();
  v_account  UUID;
  v_actor    TEXT;
  v_contact  TEXT;
  v_count    INTEGER := 0;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT account_id, COALESCE(NULLIF(name, ''), phone) INTO v_account, v_contact
  FROM contacts WHERE id = p_contact_id;
  IF v_account IS NULL OR NOT is_account_member(v_account, 'agent') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  IF p_conversation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM conversations WHERE id = p_conversation_id AND account_id = v_account
  ) THEN
    p_conversation_id := NULL;
  END IF;

  SELECT COALESCE(NULLIF(full_name, ''), 'A teammate') INTO v_actor
  FROM profiles WHERE user_id = v_caller;

  INSERT INTO notifications (account_id, user_id, type, conversation_id, contact_id, actor_user_id, title, body)
  SELECT v_account, p.user_id, 'mention', p_conversation_id, p_contact_id, v_caller,
         COALESCE(v_actor, 'A teammate') || ' mentioned you on ' || COALESCE(v_contact, 'a contact'),
         left(p_note, 280)
  FROM profiles p
  WHERE p.account_id = v_account
    AND p.user_id = ANY(p_user_ids)
    AND p.user_id <> v_caller;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION notify_mentions(UUID, UUID, UUID[], TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION notify_mentions(UUID, UUID, UUID[], TEXT) TO authenticated;
