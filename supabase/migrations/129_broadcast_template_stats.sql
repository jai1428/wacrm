-- ============================================================
-- 129: Count broadcast messages in template performance and best time
--
-- Broadcast messages are kept in broadcast_recipients, not in messages,
-- so template_performance (126) and send_time_insights (127) only saw
-- templates sent from chats, flows and automations. Both now add the
-- broadcast messages of the period: their delivery and read status,
-- replies, button taps and opt-outs in the contact's chat within 24
-- hours, conversions, and cost (the wallet entry has the same message
-- id). A broadcast message that failed with Meta error 131050 counts as
-- a contact who had stopped marketing messages.
--
-- Safe to run more than once.
-- ============================================================

CREATE OR REPLACE FUNCTION public.template_performance(p_from DATE, p_to DATE, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_admin BOOLEAN;
  v_tz TEXT := report_valid_tz(p_tz);
  v_start TIMESTAMPTZ;
  v_end TIMESTAMPTZ;
  v_rows JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'agent') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 366 THEN
    RAISE EXCEPTION 'Pick a period of up to a year' USING ERRCODE = '22023';
  END IF;
  v_admin := is_account_member(v_account, 'admin');
  v_start := p_from::timestamp AT TIME ZONE v_tz;
  v_end := (p_to + 1)::timestamp AT TIME ZONE v_tz;

  WITH sends AS (
    SELECT m.id, m.message_id, m.template_name AS name, m.status, m.created_at,
           m.conversation_id, cv.contact_id, NULL::text AS bc_language, false AS from_broadcast
    FROM messages m
    JOIN conversations cv ON cv.id = m.conversation_id
    WHERE cv.account_id = v_account
      AND m.content_type = 'template'
      AND m.sender_type <> 'customer'
      AND m.template_name IS NOT NULL
      AND m.created_at >= v_start AND m.created_at < v_end
    UNION ALL
    -- Broadcast messages live in broadcast_recipients, not in messages.
    SELECT br.id, br.whatsapp_message_id, b.template_name,
           CASE WHEN br.status IN ('read', 'replied') OR br.read_at IS NOT NULL THEN 'read'
                WHEN br.status = 'delivered' OR br.delivered_at IS NOT NULL THEN 'delivered'
                WHEN br.status = 'failed' THEN 'failed'
                ELSE 'sent' END,
           coalesce(br.sent_at, br.created_at),
           cv.id, br.contact_id, b.template_language, true
    FROM broadcast_recipients br
    JOIN broadcasts b ON b.id = br.broadcast_id
    LEFT JOIN conversations cv ON cv.account_id = v_account AND cv.contact_id = br.contact_id
    WHERE b.account_id = v_account
      AND br.status <> 'pending'
      AND b.template_name IS NOT NULL
      AND coalesce(br.sent_at, br.created_at) >= v_start AND coalesce(br.sent_at, br.created_at) < v_end
  ),
  tmpl AS (
    SELECT t.id, t.name, t.language, t.category, t.header_type, t.buttons, t.body_text,
           t.quality_score, t.status,
           count(*) OVER (PARTITION BY t.name) AS same_name
    FROM message_templates t
    WHERE t.account_id = v_account
  ),
  resolved AS (
    SELECT s.*,
           coalesce(
             s.bc_language,
             (SELECT b.template_language
                FROM broadcast_recipients br JOIN broadcasts b ON b.id = br.broadcast_id
               WHERE s.message_id IS NOT NULL AND br.whatsapp_message_id = s.message_id
                 AND b.account_id = v_account
               LIMIT 1),
             (SELECT t.language FROM tmpl t WHERE t.name = s.name AND t.same_name = 1)
           ) AS language
    FROM sends s
  ),
  measured AS (
    SELECT r.name, r.language, r.status, r.from_broadcast,
           r.status <> 'failed' AND EXISTS (
             SELECT 1 FROM messages c
             WHERE c.conversation_id = r.conversation_id AND c.sender_type = 'customer'
               AND c.created_at > r.created_at AND c.created_at <= r.created_at + interval '24 hours'
           ) AS replied,
           r.status <> 'failed' AND (
             (NOT r.from_broadcast AND EXISTS (
               SELECT 1 FROM messages c
               WHERE c.reply_to_message_id = r.id AND c.sender_type = 'customer'
                 AND c.content_type = 'interactive'
             ))
             -- Broadcast messages have no chat row to reply to: a button tap within 24 hours counts.
             OR (r.from_broadcast AND EXISTS (
               SELECT 1 FROM messages c
               WHERE c.conversation_id = r.conversation_id AND c.sender_type = 'customer'
                 AND c.content_type = 'interactive'
                 AND c.created_at > r.created_at AND c.created_at <= r.created_at + interval '24 hours'
             ))
           ) AS clicked,
           r.status <> 'failed' AND EXISTS (
             SELECT 1 FROM messages c
             WHERE c.conversation_id = r.conversation_id AND c.sender_type = 'customer'
               AND c.created_at > r.created_at AND c.created_at <= r.created_at + interval '24 hours'
               AND lower(btrim(coalesce(c.content_text, ''))) ~
                   '^(stop|stop all|stop promotions|stop promotion|unsubscribe|opt out|optout|opt-out|band karo|बंद करो|बंद)[.! ]*$'
           ) AS opted_out,
           (r.status <> 'failed' AND r.contact_id IS NOT NULL AND (
             EXISTS (SELECT 1 FROM deals d WHERE d.account_id = v_account AND d.contact_id = r.contact_id
                       AND ((d.created_at > r.created_at AND d.created_at <= r.created_at + interval '7 days')
                         OR (d.status = 'won' AND d.closed_at > r.created_at AND d.closed_at <= r.created_at + interval '7 days')))
             OR EXISTS (SELECT 1 FROM wa_form_responses f WHERE f.account_id = v_account AND f.contact_id = r.contact_id
                          AND f.created_at > r.created_at AND f.created_at <= r.created_at + interval '7 days')
             OR EXISTS (SELECT 1 FROM store_orders o WHERE o.account_id = v_account AND o.contact_id = r.contact_id
                          AND o.created_at > r.created_at AND o.created_at <= r.created_at + interval '7 days')
           )) AS converted,
           l.meta_rate, l.fee
    FROM resolved r
    LEFT JOIN LATERAL (
      SELECT (w.details->>'meta_rate_inr')::numeric AS meta_rate, -w.charged / 100.0 AS fee
      FROM wallet_ledger w
      WHERE r.message_id IS NOT NULL AND w.account_id = v_account AND w.kind = 'message'
        AND w.entry = 'usage' AND w.ref = r.message_id
      LIMIT 1
    ) l ON TRUE
  ),
  grouped AS (
    SELECT m.name, m.language,
           count(*) AS sent,
           count(*) FILTER (WHERE m.status = 'failed') AS failed,
           count(*) FILTER (WHERE m.status IN ('delivered', 'read')) AS delivered,
           count(*) FILTER (WHERE m.status = 'read') AS read,
           count(*) FILTER (WHERE m.replied) AS replied,
           count(*) FILTER (WHERE m.clicked) AS clicked,
           count(*) FILTER (WHERE m.opted_out) AS opt_outs,
           count(*) FILTER (WHERE m.converted) AS converted,
           count(*) FILTER (WHERE m.fee IS NOT NULL) AS charged,
           sum(coalesce(m.meta_rate, 0) + coalesce(m.fee, 0)) FILTER (WHERE m.fee IS NOT NULL) AS cost
    FROM measured m
    GROUP BY m.name, m.language
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'name', g.name,
           'language', g.language,
           'templateId', CASE WHEN g.language IS NOT NULL THEN t.id END,
           'category', t.category,
           'headerType', t.header_type,
           'buttons', coalesce((SELECT jsonb_agg(DISTINCT b->>'type') FROM jsonb_array_elements(
                                  CASE WHEN jsonb_typeof(t.buttons) = 'array' THEN t.buttons ELSE '[]'::jsonb END) b), '[]'::jsonb),
           'bodyLength', length(coalesce(t.body_text, '')),
           'quality', t.quality_score,
           'status', t.status,
           'sent', g.sent,
           'failed', g.failed,
           'delivered', g.delivered,
           'read', g.read,
           'replied', g.replied,
           'clicked', g.clicked,
           'optOuts', g.opt_outs,
           'converted', g.converted,
           'charged', CASE WHEN v_admin THEN g.charged END,
           'costInr', CASE WHEN v_admin AND g.charged > 0 THEN round(g.cost, 2) END
         ) ORDER BY g.sent DESC, g.name), '[]'::jsonb)
    INTO v_rows
  FROM grouped g
  LEFT JOIN LATERAL (
    SELECT * FROM tmpl t
    WHERE t.name = g.name AND (g.language IS NULL OR t.language = g.language)
    ORDER BY t.status = 'APPROVED' DESC, t.language
    LIMIT 1
  ) t ON TRUE;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'timeZone', v_tz,
    'showCost', v_admin,
    'templates', v_rows
  );
END;
$$;
ALTER FUNCTION public.template_performance(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.template_performance(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.template_performance(DATE, DATE, TEXT) TO authenticated;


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

  -- Broadcast messages (kept in broadcast_recipients, not in messages).
  INSERT INTO pg_temp.sti_sends
  SELECT s.id, s.contact_id, s.name, s.status, s.error_code, s.at,
         extract(isodow FROM s.at AT TIME ZONE v_tz)::int,
         extract(hour FROM s.at AT TIME ZONE v_tz)::int,
         s.status <> 'failed' AND s.conversation_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM messages c
           WHERE c.conversation_id = s.conversation_id AND c.sender_type = 'customer'
             AND c.created_at > s.at AND c.created_at <= s.at + interval '24 hours'
         ),
         (s.status = 'failed' AND s.error_code = 131050) OR (s.status <> 'failed' AND s.conversation_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM messages c
           WHERE c.conversation_id = s.conversation_id AND c.sender_type = 'customer'
             AND c.created_at > s.at AND c.created_at <= s.at + interval '24 hours'
             AND lower(btrim(coalesce(c.content_text, ''))) ~
                 '^(stop|stop all|stop promotions|stop promotion|unsubscribe|opt out|optout|opt-out|band karo|बंद करो|बंद)[.! ]*$'
         )),
         s.conversation_id IS NULL OR NOT EXISTS (
           SELECT 1 FROM messages c
           WHERE c.conversation_id = s.conversation_id AND c.sender_type = 'customer'
             AND c.created_at > s.at - interval '24 hours' AND c.created_at < s.at
         )
  FROM (
    SELECT br.id, br.contact_id, b.template_name AS name,
           CASE WHEN br.status IN ('read', 'replied') OR br.read_at IS NOT NULL THEN 'read'
                WHEN br.status = 'delivered' OR br.delivered_at IS NOT NULL THEN 'delivered'
                WHEN br.status = 'failed' THEN 'failed'
                ELSE 'sent' END AS status,
           CASE WHEN br.error_message LIKE '%131050%' THEN 131050 END AS error_code,
           coalesce(br.sent_at, br.created_at) AS at,
           cv.id AS conversation_id
    FROM broadcast_recipients br
    JOIN broadcasts b ON b.id = br.broadcast_id
    LEFT JOIN conversations cv ON cv.account_id = v_account AND cv.contact_id = br.contact_id
    WHERE b.account_id = v_account
      AND br.status <> 'pending'
      AND b.template_name IS NOT NULL
      AND coalesce(br.sent_at, br.created_at) >= v_since
  ) s;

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


-- Check: expect 2
SELECT count(*) AS functions FROM pg_proc WHERE proname IN ('template_performance', 'send_time_insights');
