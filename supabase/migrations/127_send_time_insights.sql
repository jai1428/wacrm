-- ============================================================
-- 127: Best time to send and how often
--
-- send_time_insights(days, tz) looks at the workspace's own history
-- for the last `days` days (7 to 365) and returns:
--   slots     - for each weekday (1 = Monday) and local hour:
--               template messages sent there (not failed), delivered,
--               read, replied within 24 hours, and how many customer
--               messages arrived and from how many people (when
--               customers are active);
--   frequency - marketing template messages grouped by how many
--               marketing messages the contact had already received in
--               the 30 days before (0, 1, 2-3, 4-6, 7+): delivered,
--               replied, opt-outs (STOP-style replies within 24 hours
--               or Meta error 131050, the person stopped marketing
--               messages from the business);
--   kinds     - template messages by template type (header) and
--               whether they have quick-reply buttons: delivered,
--               replied, conversations (replied within 24 hours by a
--               contact with no open chat in the 24 hours before).
-- Suggestions are worked out in the app from these counts.
--
-- Members who can send broadcasts (agents and up) can read it.
-- Safe to run more than once.
-- ============================================================

CREATE OR REPLACE FUNCTION public.send_time_insights(p_days INT DEFAULT 90, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_tz TEXT := report_valid_tz(p_tz);
  v_days INT := least(greatest(coalesce(p_days, 90), 7), 365);
  v_since TIMESTAMPTZ;
  v_slots JSONB;
  v_freq JSONB;
  v_kinds JSONB;
  v_sends BIGINT;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'agent') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  v_since := now() - make_interval(days => v_days);

  -- Template messages sent by the workspace, with what happened next.
  CREATE TEMP TABLE IF NOT EXISTS pg_temp.sti_sends (
    id UUID, contact_id UUID, name TEXT, status TEXT, error_code INT,
    created_at TIMESTAMPTZ, dow INT, hr INT, replied BOOLEAN, opted_out BOOLEAN, fresh BOOLEAN
  ) ON COMMIT DROP;
  TRUNCATE pg_temp.sti_sends;

  INSERT INTO pg_temp.sti_sends
  SELECT m.id, cv.contact_id, m.template_name, m.status, m.error_code, m.created_at,
         extract(isodow FROM m.created_at AT TIME ZONE v_tz)::int,
         extract(hour FROM m.created_at AT TIME ZONE v_tz)::int,
         m.status <> 'failed' AND EXISTS (
           SELECT 1 FROM messages c
           WHERE c.conversation_id = m.conversation_id AND c.sender_type = 'customer'
             AND c.created_at > m.created_at AND c.created_at <= m.created_at + interval '24 hours'
         ),
         (m.status = 'failed' AND m.error_code = 131050) OR (m.status <> 'failed' AND EXISTS (
           SELECT 1 FROM messages c
           WHERE c.conversation_id = m.conversation_id AND c.sender_type = 'customer'
             AND c.created_at > m.created_at AND c.created_at <= m.created_at + interval '24 hours'
             AND lower(btrim(coalesce(c.content_text, ''))) ~
                 '^(stop|stop all|stop promotions|stop promotion|unsubscribe|opt out|optout|opt-out|band karo|बंद करो|बंद)[.! ]*$'
         )),
         NOT EXISTS (
           SELECT 1 FROM messages c
           WHERE c.conversation_id = m.conversation_id AND c.sender_type = 'customer'
             AND c.created_at > m.created_at - interval '24 hours' AND c.created_at < m.created_at
         )
  FROM messages m
  JOIN conversations cv ON cv.id = m.conversation_id
  WHERE cv.account_id = v_account
    AND m.content_type = 'template'
    AND m.sender_type <> 'customer'
    AND m.template_name IS NOT NULL
    AND m.created_at >= v_since;

  SELECT count(*) INTO v_sends FROM pg_temp.sti_sends;

  -- Weekday x hour: outcomes of sends and customer activity.
  WITH grid AS (
    SELECT d AS dow, h AS hr FROM generate_series(1, 7) d, generate_series(0, 23) h
  ),
  s AS (
    SELECT dow, hr,
           count(*) FILTER (WHERE status <> 'failed') AS sent,
           count(*) FILTER (WHERE status IN ('delivered', 'read')) AS delivered,
           count(*) FILTER (WHERE status = 'read') AS read,
           count(*) FILTER (WHERE replied) AS replied
    FROM pg_temp.sti_sends
    GROUP BY dow, hr
  ),
  a AS (
    SELECT extract(isodow FROM m.created_at AT TIME ZONE v_tz)::int AS dow,
           extract(hour FROM m.created_at AT TIME ZONE v_tz)::int AS hr,
           count(*) AS incoming,
           count(DISTINCT cv.contact_id) AS people
    FROM messages m
    JOIN conversations cv ON cv.id = m.conversation_id
    WHERE cv.account_id = v_account AND m.sender_type = 'customer' AND m.created_at >= v_since
    GROUP BY 1, 2
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'dow', g.dow, 'hour', g.hr,
           'sent', coalesce(s.sent, 0), 'delivered', coalesce(s.delivered, 0),
           'read', coalesce(s.read, 0), 'replied', coalesce(s.replied, 0),
           'incoming', coalesce(a.incoming, 0), 'people', coalesce(a.people, 0)
         ) ORDER BY g.dow, g.hr), '[]'::jsonb)
    INTO v_slots
  FROM grid g
  LEFT JOIN s ON s.dow = g.dow AND s.hr = g.hr
  LEFT JOIN a ON a.dow = g.dow AND a.hr = g.hr;

  -- Marketing messages by how many the contact already had in 30 days.
  WITH mk AS (
    SELECT s.*
    FROM pg_temp.sti_sends s
    WHERE s.contact_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM message_templates t
                  WHERE t.account_id = v_account AND t.name = s.name AND lower(t.category) = 'marketing')
  ),
  counted AS (
    SELECT mk.*,
           count(*) FILTER (WHERE mk.status <> 'failed') OVER (
             PARTITION BY mk.contact_id ORDER BY mk.created_at
             RANGE BETWEEN interval '30 days' PRECEDING AND CURRENT ROW
           ) - CASE WHEN mk.status <> 'failed' THEN 1 ELSE 0 END AS before_30d
    FROM mk
  ),
  bucketed AS (
    SELECT CASE WHEN before_30d = 0 THEN '0' WHEN before_30d = 1 THEN '1'
                WHEN before_30d <= 3 THEN '2-3' WHEN before_30d <= 6 THEN '4-6' ELSE '7+' END AS bucket,
           CASE WHEN before_30d = 0 THEN 0 WHEN before_30d = 1 THEN 1
                WHEN before_30d <= 3 THEN 2 WHEN before_30d <= 6 THEN 3 ELSE 4 END AS ord,
           status, replied, opted_out
    FROM counted
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'bucket', bucket, 'sent', sent, 'delivered', delivered, 'replied', replied, 'optOuts', opt_outs
         ) ORDER BY ord), '[]'::jsonb)
    INTO v_freq
  FROM (
    SELECT bucket, ord,
           count(*) AS sent,
           count(*) FILTER (WHERE status IN ('delivered', 'read')) AS delivered,
           count(*) FILTER (WHERE replied) AS replied,
           count(*) FILTER (WHERE opted_out) AS opt_outs
    FROM bucketed
    GROUP BY bucket, ord
  ) b;

  -- Template types.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'header', header, 'quickReplies', quick, 'sent', sent, 'delivered', delivered,
           'replied', replied, 'conversations', conversations
         ) ORDER BY delivered DESC), '[]'::jsonb)
    INTO v_kinds
  FROM (
    SELECT coalesce(lower(t.header_type), 'none') AS header,
           coalesce(t.quick, false) AS quick,
           count(*) FILTER (WHERE s.status <> 'failed') AS sent,
           count(*) FILTER (WHERE s.status IN ('delivered', 'read')) AS delivered,
           count(*) FILTER (WHERE s.replied) AS replied,
           count(*) FILTER (WHERE s.replied AND s.fresh) AS conversations
    FROM pg_temp.sti_sends s
    LEFT JOIN LATERAL (
      SELECT x.header_type,
             EXISTS (SELECT 1 FROM jsonb_array_elements(
                       CASE WHEN jsonb_typeof(x.buttons) = 'array' THEN x.buttons ELSE '[]'::jsonb END) b
                     WHERE b->>'type' = 'QUICK_REPLY') AS quick
      FROM message_templates x
      WHERE x.account_id = v_account AND x.name = s.name
      ORDER BY x.status = 'APPROVED' DESC
      LIMIT 1
    ) t ON TRUE
    GROUP BY 1, 2
  ) k;

  RETURN jsonb_build_object(
    'days', v_days,
    'timeZone', v_tz,
    'sends', v_sends,
    'slots', v_slots,
    'frequency', v_freq,
    'kinds', v_kinds
  );
END;
$$;
ALTER FUNCTION public.send_time_insights(INT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.send_time_insights(INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_time_insights(INT, TEXT) TO authenticated;

-- Check: expect 1
SELECT count(*) AS send_time_insights_fn FROM pg_proc WHERE proname = 'send_time_insights';
