-- ============================================================
-- 126: Template performance
--
-- How well each WhatsApp template works for the workspace, counted
-- from every template message it sent in a period (broadcasts, flows,
-- automations, store and booking messages and chats):
--   sent, failed, delivered, read,
--   replied   - the customer wrote back within 24 hours,
--   clicked   - the customer tapped a quick-reply button on it,
--   opt-outs  - the customer replied STOP (or similar) within 24 hours,
--   converted - within 7 days the contact got a deal, a won deal, a
--               WhatsApp form answer or a store order,
--   cost      - Meta's charge plus the Metawox fee, from the message
--               wallet (only for messages that were charged).
-- Scores, ranks and comparisons are worked out in the app from these
-- counts.
--
-- Meta's quality rating for each template is kept over time in
-- template_quality_history (every change of rating or status).
--
-- Members who can send broadcasts (agents and up) can read it; the
-- cost is only returned to owners and admins.
--
-- Safe to run more than once.
-- ============================================================

-- ------------------------------------------------------------
-- Quality rating history
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS template_quality_history (
  id BIGSERIAL PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  template_id UUID NOT NULL REFERENCES message_templates(id) ON DELETE CASCADE,
  quality TEXT,
  status TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_template_quality_history_template
  ON template_quality_history (template_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_template_quality_history_account
  ON template_quality_history (account_id, changed_at DESC);

ALTER TABLE template_quality_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS template_quality_history_select ON template_quality_history;
CREATE POLICY template_quality_history_select ON template_quality_history
  FOR SELECT USING (is_account_member(account_id));
REVOKE INSERT, UPDATE, DELETE ON template_quality_history FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_template_quality()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.account_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.quality_score IS NULL AND NEW.status IS NULL THEN
      RETURN NEW;
    END IF;
  ELSIF NEW.quality_score IS NOT DISTINCT FROM OLD.quality_score
    AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  INSERT INTO template_quality_history (account_id, template_id, quality, status)
  VALUES (NEW.account_id, NEW.id, NEW.quality_score, NEW.status);
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.record_template_quality() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_template_quality() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_record_template_quality ON message_templates;
CREATE TRIGGER trg_record_template_quality
  AFTER INSERT OR UPDATE OF quality_score, status ON message_templates
  FOR EACH ROW EXECUTE FUNCTION public.record_template_quality();

-- Start each template's history with what it is now.
INSERT INTO template_quality_history (account_id, template_id, quality, status, changed_at)
SELECT t.account_id, t.id, t.quality_score, t.status, coalesce(t.updated_at, t.created_at, now())
FROM message_templates t
WHERE t.account_id IS NOT NULL
  AND (t.quality_score IS NOT NULL OR t.status IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM template_quality_history h WHERE h.template_id = t.id);

-- ------------------------------------------------------------
-- Counts per template for a period
-- ------------------------------------------------------------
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
           m.conversation_id, cv.contact_id
    FROM messages m
    JOIN conversations cv ON cv.id = m.conversation_id
    WHERE cv.account_id = v_account
      AND m.content_type = 'template'
      AND m.sender_type <> 'customer'
      AND m.template_name IS NOT NULL
      AND m.created_at >= v_start AND m.created_at < v_end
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
    SELECT r.name, r.language, r.status,
           r.status <> 'failed' AND EXISTS (
             SELECT 1 FROM messages c
             WHERE c.conversation_id = r.conversation_id AND c.sender_type = 'customer'
               AND c.created_at > r.created_at AND c.created_at <= r.created_at + interval '24 hours'
           ) AS replied,
           r.status <> 'failed' AND EXISTS (
             SELECT 1 FROM messages c
             WHERE c.reply_to_message_id = r.id AND c.sender_type = 'customer'
               AND c.content_type = 'interactive'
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

-- Check: expect 1, 1, 1
SELECT
  (SELECT count(*) FROM information_schema.tables WHERE table_name = 'template_quality_history') AS history_table,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_record_template_quality') AS history_trigger,
  (SELECT count(*) FROM pg_proc WHERE proname = 'template_performance') AS performance_fn;
