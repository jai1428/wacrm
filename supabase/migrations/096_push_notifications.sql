-- 096: Phone and desktop push notifications (roadmap #40)
--
-- Each teammate can turn on push on their phone (installed app) or
-- computer. A push goes out for every notification they get (assigned,
-- mentions, follow-ups, wallet) and, if they choose, for new customer
-- messages in chats assigned to them. Delivery runs on the server
-- (/api/push/deliver), called by the database through pg_net.

-- The server's VAPID key pair, made on first use. Server only.
CREATE TABLE IF NOT EXISTS push_keys (
  id           INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_key   TEXT NOT NULL,
  private_enc  TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE push_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON push_keys FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id       UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  endpoint         TEXT NOT NULL UNIQUE CHECK (char_length(endpoint) BETWEEN 20 AND 1000),
  p256dh           TEXT NOT NULL CHECK (char_length(p256dh) BETWEEN 80 AND 100),
  auth_key         TEXT NOT NULL CHECK (char_length(auth_key) BETWEEN 16 AND 40),
  device_label     TEXT CHECK (device_label IS NULL OR char_length(device_label) <= 80),
  new_messages     BOOLEAN NOT NULL DEFAULT TRUE,
  failure_count    INTEGER NOT NULL DEFAULT 0,
  last_success_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS push_subscriptions_select ON push_subscriptions;
CREATE POLICY push_subscriptions_select ON push_subscriptions FOR SELECT USING (user_id = auth.uid());
DROP POLICY IF EXISTS push_subscriptions_delete ON push_subscriptions;
CREATE POLICY push_subscriptions_delete ON push_subscriptions FOR DELETE USING (user_id = auth.uid());
DROP POLICY IF EXISTS push_subscriptions_update ON push_subscriptions;
CREATE POLICY push_subscriptions_update ON push_subscriptions FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
-- Browsers may only switch new-message pushes on or off; devices are added by the server.
REVOKE INSERT, UPDATE ON push_subscriptions FROM anon, authenticated;
GRANT UPDATE (new_messages) ON push_subscriptions TO authenticated;

-- Asks the server to deliver a push. Never blocks or fails the insert.
CREATE OR REPLACE FUNCTION push_request(p_kind TEXT, p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM net.http_post(
    url := 'https://metawox.com/api/push/deliver',
    body := jsonb_build_object('kind', p_kind, 'id', p_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
    timeout_milliseconds := 10000
  );
EXCEPTION WHEN OTHERS THEN
  -- Push is a nice-to-have; the notification itself must still be saved.
  NULL;
END;
$$;
REVOKE ALL ON FUNCTION push_request(TEXT, UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION push_on_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = NEW.user_id) THEN
    PERFORM push_request('notification', NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_push_on_notification ON notifications;
CREATE TRIGGER trg_push_on_notification AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION push_on_notification();

-- New customer message in a chat assigned to someone with push on.
CREATE OR REPLACE FUNCTION push_on_customer_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_agent UUID;
BEGIN
  SELECT assigned_agent_id INTO v_agent FROM conversations WHERE id = NEW.conversation_id;
  IF v_agent IS NOT NULL AND EXISTS (SELECT 1 FROM push_subscriptions WHERE user_id = v_agent AND new_messages) THEN
    PERFORM push_request('message', NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_push_on_customer_message ON messages;
CREATE TRIGGER trg_push_on_customer_message AFTER INSERT ON messages
  FOR EACH ROW WHEN (NEW.sender_type = 'customer') EXECUTE FUNCTION push_on_customer_message();
