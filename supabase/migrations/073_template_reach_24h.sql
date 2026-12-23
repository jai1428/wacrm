-- 073: how many different people a workspace has sent a template to in
-- the last 24 hours. Meta's daily messaging limit counts unique people
-- reached with templates in a rolling 24 hours, so the broadcast screen
-- shows this beside the limit.
--
-- Counts contacts from broadcasts (broadcast_recipients) and from inbox,
-- automation and API sends (messages with content_type = 'template'),
-- once each. Failed and not-yet-sent recipients are left out. It is an
-- estimate: templates sent from outside Metawox are not seen, and Meta
-- does not count templates sent inside an open customer-service window.

CREATE INDEX IF NOT EXISTS idx_messages_template_recent
  ON messages (created_at)
  WHERE content_type = 'template';

CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_sent_at
  ON broadcast_recipients (broadcast_id, sent_at)
  WHERE sent_at IS NOT NULL;

CREATE OR REPLACE FUNCTION template_reach_24h(p_account_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since TIMESTAMPTZ := NOW() - INTERVAL '24 hours';
  v_count INTEGER;
BEGIN
  IF auth.role() <> 'service_role' AND NOT is_account_member(p_account_id) THEN
    RAISE EXCEPTION 'not a member of this workspace' USING ERRCODE = '42501';
  END IF;

  SELECT COUNT(*) INTO v_count FROM (
    SELECT br.contact_id
    FROM broadcasts b
    JOIN broadcast_recipients br ON br.broadcast_id = b.id
    WHERE b.account_id = p_account_id
      -- a broadcast that reached someone in the last day was created in
      -- the last week; keeps the scan to recent broadcasts
      AND b.created_at >= NOW() - INTERVAL '7 days'
      AND br.sent_at >= v_since
      AND br.status <> 'failed'
    UNION
    SELECT c.contact_id
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = p_account_id
      AND m.content_type = 'template'
      AND m.sender_type <> 'customer'
      AND m.created_at >= v_since
      AND m.status <> 'failed'
  ) reached;

  RETURN COALESCE(v_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION template_reach_24h(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION template_reach_24h(UUID) TO authenticated, service_role;
