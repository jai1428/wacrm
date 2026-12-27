-- 108: Dashboard by channel (roadmap #56)
--
-- channel_report(p_days, p_tz): for each channel (whatsapp, instagram,
-- messenger) in the dashboard's period:
--   * chats            conversations with at least one message
--   * new_chats        conversations started in the period
--   * messages_in      customer messages
--   * messages_out     team, AI and bot messages that didn't fail
--   * waiting_turns    customer turns (first customer message after a reply)
--   * answered_turns   of those, turns that got a reply
--   * median_reply_seconds  median time from a customer turn to the reply
-- Same caller check and period as dashboard_overview: the caller's own
-- workspace, periods of 1, 7, 30 or 90 days counted in their time zone.

CREATE OR REPLACE FUNCTION public.channel_report(
  p_days INTEGER,
  p_tz TEXT DEFAULT 'UTC'
) RETURNS TABLE (
  channel TEXT,
  chats BIGINT,
  new_chats BIGINT,
  messages_in BIGINT,
  messages_out BIGINT,
  waiting_turns BIGINT,
  answered_turns BIGINT,
  median_reply_seconds DOUBLE PRECISION
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_account UUID;
  v_tz TEXT := 'UTC';
  v_start TIMESTAMPTZ;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;
  IF p_days IS NULL OR p_days NOT IN (1, 7, 30, 90) THEN
    RAISE EXCEPTION 'p_days must be one of 1, 7, 30, 90' USING ERRCODE = '22023';
  END IF;
  IF p_tz IS NOT NULL THEN
    BEGIN
      PERFORM now() AT TIME ZONE p_tz;
      v_tz := p_tz;
    EXCEPTION WHEN invalid_parameter_value THEN
      v_tz := 'UTC';
    END;
  END IF;
  v_start := (date_trunc('day', now() AT TIME ZONE v_tz) - make_interval(days => p_days - 1)) AT TIME ZONE v_tz;

  RETURN QUERY
  WITH msgs AS (
    SELECT c.channel AS ch, m.conversation_id, m.created_at,
           m.sender_type = 'customer' AS is_customer,
           lag(m.sender_type = 'customer') OVER w AS prev_customer,
           min(CASE WHEN m.sender_type <> 'customer' THEN m.created_at END)
             OVER (PARTITION BY m.conversation_id ORDER BY m.created_at, m.id
                   ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING) AS next_reply_at
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.created_at >= v_start
      AND (m.sender_type = 'customer' OR m.status IS DISTINCT FROM 'failed')
    WINDOW w AS (PARTITION BY m.conversation_id ORDER BY m.created_at, m.id)
  ),
  per_channel AS (
    SELECT ch,
           count(DISTINCT conversation_id) AS chats,
           count(*) FILTER (WHERE is_customer) AS messages_in,
           count(*) FILTER (WHERE NOT is_customer) AS messages_out,
           count(*) FILTER (WHERE is_customer AND prev_customer IS DISTINCT FROM true) AS waiting_turns,
           count(*) FILTER (WHERE is_customer AND prev_customer IS DISTINCT FROM true AND next_reply_at IS NOT NULL) AS answered_turns,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM next_reply_at - created_at))
             FILTER (WHERE is_customer AND prev_customer IS DISTINCT FROM true AND next_reply_at IS NOT NULL) AS median_reply_seconds
    FROM msgs
    GROUP BY ch
  ),
  started AS (
    SELECT c.channel AS ch, count(*) AS new_chats
    FROM conversations c
    WHERE c.account_id = v_account AND c.created_at >= v_start
    GROUP BY c.channel
  )
  SELECT k.ch::TEXT,
         coalesce(p.chats, 0)::BIGINT,
         coalesce(s.new_chats, 0)::BIGINT,
         coalesce(p.messages_in, 0)::BIGINT,
         coalesce(p.messages_out, 0)::BIGINT,
         coalesce(p.waiting_turns, 0)::BIGINT,
         coalesce(p.answered_turns, 0)::BIGINT,
         p.median_reply_seconds::DOUBLE PRECISION
  FROM (SELECT ch FROM per_channel UNION SELECT ch FROM started) k
  LEFT JOIN per_channel p ON p.ch = k.ch
  LEFT JOIN started s ON s.ch = k.ch
  ORDER BY coalesce(p.chats, 0) DESC, k.ch;
END;
$$;

REVOKE ALL ON FUNCTION public.channel_report(INTEGER, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.channel_report(INTEGER, TEXT) TO authenticated;

-- Check:
--   SELECT count(*) FROM pg_proc WHERE proname = 'channel_report'; -- 1
