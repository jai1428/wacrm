-- ============================================================
-- 130: Broadcast A/B tests (roadmap #77)
--
-- A test sends 2 to 4 versions of a broadcast (different templates,
-- content or images) to a share of the audience, waits, picks the
-- version that did best on the chosen measure, and sends it to everyone
-- else: by itself, or once someone approves.
--
-- broadcast_experiments   the test: versions share, wait, measure,
--                         automatic or approved, status and winner.
-- broadcasts.experiment_id / variant_label
--                         each version is a normal server broadcast
--                         ('A'..'D'); the send to everyone else is one
--                         more broadcast with label 'rest'.
-- experiment_holdouts     the people who wait for the winner, with the
--                         template values for every version already
--                         worked out, so the winner can go out from the
--                         server without the browser.
-- experiment_results(id)  per version: sent, delivered, read, replied,
--                         button taps and conversions (7 days).
-- experiment_send_winner(id, label)
--                         creates and starts the send to everyone else.
-- experiment_decide_due() runs every 5 minutes: once the wait is over
--                         and every version has finished sending, it
--                         picks the winner and sends it, or asks.
--
-- Safe to run more than once.
-- ============================================================

CREATE TABLE IF NOT EXISTS broadcast_experiments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  test_share SMALLINT NOT NULL DEFAULT 20 CHECK (test_share BETWEEN 5 AND 50),
  wait_minutes INTEGER NOT NULL DEFAULT 240 CHECK (wait_minutes BETWEEN 30 AND 4320),
  metric TEXT NOT NULL DEFAULT 'replies' CHECK (metric IN ('replies', 'reads', 'clicks', 'conversions')),
  auto_send BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'testing', 'awaiting_approval', 'sending_winner', 'done', 'cancelled')),
  starts_at TIMESTAMPTZ,
  decide_at TIMESTAMPTZ,
  winner_label TEXT CHECK (winner_label IS NULL OR winner_label IN ('A', 'B', 'C', 'D')),
  winner_picked_by TEXT CHECK (winner_picked_by IS NULL OR winner_picked_by IN ('auto', 'person')),
  rest_broadcast_id UUID REFERENCES broadcasts(id) ON DELETE SET NULL,
  note TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_broadcast_experiments_account ON broadcast_experiments (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_broadcast_experiments_due ON broadcast_experiments (decide_at) WHERE status = 'testing';

ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS experiment_id UUID REFERENCES broadcast_experiments(id) ON DELETE SET NULL;
ALTER TABLE broadcasts ADD COLUMN IF NOT EXISTS variant_label TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'broadcasts_variant_label_check') THEN
    ALTER TABLE broadcasts ADD CONSTRAINT broadcasts_variant_label_check
      CHECK (variant_label IS NULL OR variant_label IN ('A', 'B', 'C', 'D', 'rest'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_broadcasts_experiment ON broadcasts (experiment_id) WHERE experiment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS experiment_holdouts (
  experiment_id UUID NOT NULL REFERENCES broadcast_experiments(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  params JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (experiment_id, contact_id)
);

ALTER TABLE broadcast_experiments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS broadcast_experiments_select ON broadcast_experiments;
CREATE POLICY broadcast_experiments_select ON broadcast_experiments FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS broadcast_experiments_insert ON broadcast_experiments;
CREATE POLICY broadcast_experiments_insert ON broadcast_experiments FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS broadcast_experiments_update ON broadcast_experiments;
CREATE POLICY broadcast_experiments_update ON broadcast_experiments FOR UPDATE USING (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS broadcast_experiments_delete ON broadcast_experiments;
CREATE POLICY broadcast_experiments_delete ON broadcast_experiments FOR DELETE USING (is_account_member(account_id, 'agent'));

ALTER TABLE experiment_holdouts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS experiment_holdouts_select ON experiment_holdouts;
CREATE POLICY experiment_holdouts_select ON experiment_holdouts FOR SELECT USING (
  EXISTS (SELECT 1 FROM broadcast_experiments e WHERE e.id = experiment_id AND is_account_member(e.account_id)));
DROP POLICY IF EXISTS experiment_holdouts_modify ON experiment_holdouts;
CREATE POLICY experiment_holdouts_modify ON experiment_holdouts FOR ALL USING (
  EXISTS (SELECT 1 FROM broadcast_experiments e WHERE e.id = experiment_id AND is_account_member(e.account_id, 'agent')))
  WITH CHECK (
  EXISTS (SELECT 1 FROM broadcast_experiments e WHERE e.id = experiment_id AND is_account_member(e.account_id, 'agent')));

-- The winner and the rest are picked by the functions below, not by hand.
CREATE OR REPLACE FUNCTION public.broadcast_experiments_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.winner_label IS DISTINCT FROM OLD.winner_label
       OR NEW.rest_broadcast_id IS DISTINCT FROM OLD.rest_broadcast_id
       OR NEW.winner_picked_by IS DISTINCT FROM OLD.winner_picked_by
       OR (NEW.status IN ('sending_winner', 'done') AND NEW.status IS DISTINCT FROM OLD.status) THEN
      RAISE EXCEPTION 'Use Send winner to pick the winner' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_broadcast_experiments_guard ON broadcast_experiments;
CREATE TRIGGER trg_broadcast_experiments_guard
  BEFORE UPDATE ON broadcast_experiments
  FOR EACH ROW EXECUTE FUNCTION public.broadcast_experiments_guard();

-- Notifications for tests waiting for a decision.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request',
                  'broadcast_paused', 'ai_limit', 'report_digest', 'lead_assigned', 'ab_test'));

-- ------------------------------------------------------------
-- Results per version
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.experiment_results(p_experiment UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_rows JSONB;
BEGIN
  SELECT e.account_id INTO v_account FROM broadcast_experiments e WHERE e.id = p_experiment;
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'Test not found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NOT NULL AND NOT is_account_member(v_account) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  WITH r AS (
    SELECT b.id AS broadcast_id, b.variant_label, b.template_name, b.status AS broadcast_status,
           br.status, br.contact_id, coalesce(br.sent_at, br.created_at) AS at,
           (br.status IN ('delivered', 'read', 'replied') OR br.delivered_at IS NOT NULL) AS delivered,
           (br.status IN ('read', 'replied') OR br.read_at IS NOT NULL) AS read,
           (br.status = 'replied' OR br.replied_at IS NOT NULL) AS replied,
           cv.id AS conversation_id
    FROM broadcasts b
    JOIN broadcast_recipients br ON br.broadcast_id = b.id
    LEFT JOIN conversations cv ON cv.account_id = v_account AND cv.contact_id = br.contact_id
    WHERE b.experiment_id = p_experiment AND b.variant_label IN ('A', 'B', 'C', 'D')
  ),
  m AS (
    SELECT r.*,
           r.status NOT IN ('pending', 'failed') AND r.conversation_id IS NOT NULL AND EXISTS (
             SELECT 1 FROM messages c
             WHERE c.conversation_id = r.conversation_id AND c.sender_type = 'customer'
               AND c.content_type = 'interactive'
               AND c.created_at > r.at AND c.created_at <= r.at + interval '24 hours'
           ) AS clicked,
           r.status NOT IN ('pending', 'failed') AND (
             EXISTS (SELECT 1 FROM deals d WHERE d.account_id = v_account AND d.contact_id = r.contact_id
                       AND ((d.created_at > r.at AND d.created_at <= r.at + interval '7 days')
                         OR (d.status = 'won' AND d.closed_at > r.at AND d.closed_at <= r.at + interval '7 days')))
             OR EXISTS (SELECT 1 FROM wa_form_responses f WHERE f.account_id = v_account AND f.contact_id = r.contact_id
                          AND f.created_at > r.at AND f.created_at <= r.at + interval '7 days')
             OR EXISTS (SELECT 1 FROM store_orders o WHERE o.account_id = v_account AND o.contact_id = r.contact_id
                          AND o.created_at > r.at AND o.created_at <= r.at + interval '7 days')
           ) AS converted
    FROM r
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'label', variant_label, 'broadcastId', broadcast_id, 'template', template_name,
           'broadcastStatus', broadcast_status,
           'recipients', n, 'pending', pending, 'sent', sent, 'failed', failed,
           'delivered', delivered, 'read', read, 'replied', replied, 'clicked', clicked, 'converted', converted
         ) ORDER BY variant_label), '[]'::jsonb)
    INTO v_rows
  FROM (
    SELECT variant_label, broadcast_id, template_name, broadcast_status,
           count(*) AS n,
           count(*) FILTER (WHERE status = 'pending') AS pending,
           count(*) FILTER (WHERE status <> 'pending') AS sent,
           count(*) FILTER (WHERE status = 'failed') AS failed,
           count(*) FILTER (WHERE delivered) AS delivered,
           count(*) FILTER (WHERE read) AS read,
           count(*) FILTER (WHERE replied) AS replied,
           count(*) FILTER (WHERE clicked) AS clicked,
           count(*) FILTER (WHERE converted) AS converted
    FROM m
    GROUP BY variant_label, broadcast_id, template_name, broadcast_status
  ) x;

  RETURN jsonb_build_object(
    'variants', v_rows,
    'holdouts', (SELECT count(*) FROM experiment_holdouts h WHERE h.experiment_id = p_experiment)
  );
END;
$$;
ALTER FUNCTION public.experiment_results(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.experiment_results(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.experiment_results(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------
-- Send the winner to everyone else
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.experiment_send_winner(p_experiment UUID, p_label TEXT, p_by TEXT DEFAULT 'person')
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exp broadcast_experiments%ROWTYPE;
  v_win broadcasts%ROWTYPE;
  v_new UUID;
  v_count INTEGER;
BEGIN
  SELECT * INTO v_exp FROM broadcast_experiments WHERE id = p_experiment FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Test not found' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NOT NULL AND NOT is_account_member(v_exp.account_id, 'agent') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF v_exp.status NOT IN ('testing', 'awaiting_approval') THEN
    RAISE EXCEPTION 'This test has already been decided' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_win FROM broadcasts
  WHERE experiment_id = p_experiment AND variant_label = p_label;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That version is not part of this test' USING ERRCODE = '22023';
  END IF;

  SELECT count(*) INTO v_count FROM experiment_holdouts WHERE experiment_id = p_experiment;

  IF v_count > 0 THEN
    INSERT INTO broadcasts (user_id, account_id, name, template_name, template_language, template_variables,
                            audience_filter, status, send_mode, header_media_url, experiment_id, variant_label,
                            total_recipients, sent_count, delivered_count, read_count, replied_count, failed_count)
    VALUES (coalesce(auth.uid(), v_exp.created_by, v_win.user_id), v_exp.account_id,
            left(v_exp.name, 180) || ' · ' || p_label || ' to everyone else',
            v_win.template_name, v_win.template_language, v_win.template_variables,
            v_win.audience_filter, 'draft', 'server', v_win.header_media_url, p_experiment, 'rest',
            v_count, 0, 0, 0, 0, 0)
    RETURNING id INTO v_new;

    INSERT INTO broadcast_recipients (broadcast_id, contact_id, status, template_params)
    SELECT v_new, h.contact_id, 'pending', coalesce(h.params -> p_label, '[]'::jsonb)
    FROM experiment_holdouts h
    JOIN contacts c ON c.id = h.contact_id
    WHERE h.experiment_id = p_experiment;

    -- Only now does the server pick it up.
    UPDATE broadcasts SET status = 'sending' WHERE id = v_new;
  END IF;

  UPDATE broadcast_experiments
     SET status = CASE WHEN v_new IS NULL THEN 'done' ELSE 'sending_winner' END,
         winner_label = p_label,
         winner_picked_by = CASE WHEN p_by = 'auto' THEN 'auto' ELSE 'person' END,
         rest_broadcast_id = v_new,
         decided_at = now()
   WHERE id = p_experiment;

  DELETE FROM experiment_holdouts WHERE experiment_id = p_experiment;
  RETURN v_new;
END;
$$;
ALTER FUNCTION public.experiment_send_winner(UUID, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.experiment_send_winner(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.experiment_send_winner(UUID, TEXT, TEXT) TO authenticated, service_role;

-- ------------------------------------------------------------
-- Decide tests whose wait is over
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.experiment_decide_due()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exp broadcast_experiments%ROWTYPE;
  v_res JSONB;
  v_best TEXT;
  v_best_rate NUMERIC;
  v_second_rate NUMERIC;
  v_delivered BIGINT;
  v_v JSONB;
  v_rate NUMERIC;
  v_done INTEGER := 0;
  v_note TEXT;
BEGIN
  FOR v_exp IN
    SELECT * FROM broadcast_experiments
    WHERE status = 'testing' AND decide_at <= now()
    ORDER BY decide_at
    LIMIT 20
    FOR UPDATE SKIP LOCKED
  LOOP
    -- Wait until every version has finished sending.
    IF EXISTS (SELECT 1 FROM broadcasts b WHERE b.experiment_id = v_exp.id
                 AND b.variant_label IN ('A', 'B', 'C', 'D') AND b.status IN ('draft', 'scheduled', 'sending')) THEN
      CONTINUE;
    END IF;

    v_res := experiment_results(v_exp.id);
    v_best := NULL; v_best_rate := -1; v_second_rate := -1; v_delivered := 0;
    FOR v_v IN SELECT * FROM jsonb_array_elements(v_res -> 'variants') LOOP
      v_delivered := v_delivered + (v_v ->> 'delivered')::bigint;
      v_rate := CASE WHEN (v_v ->> 'delivered')::numeric > 0 THEN
                  (v_v ->> CASE v_exp.metric WHEN 'reads' THEN 'read' WHEN 'clicks' THEN 'clicked'
                                             WHEN 'conversions' THEN 'converted' ELSE 'replied' END)::numeric
                  / (v_v ->> 'delivered')::numeric
                ELSE 0 END;
      IF v_rate > v_best_rate THEN
        v_second_rate := v_best_rate; v_best_rate := v_rate; v_best := v_v ->> 'label';
      ELSIF v_rate > v_second_rate THEN
        v_second_rate := v_rate;
      END IF;
    END LOOP;

    v_note := CASE
      WHEN v_delivered = 0 THEN 'no_delivered'
      WHEN v_best_rate <= 0 THEN 'no_result'
      WHEN v_best_rate = v_second_rate THEN 'tie'
      ELSE NULL END;

    IF v_exp.auto_send AND v_note IS NULL AND v_best IS NOT NULL THEN
      PERFORM experiment_send_winner(v_exp.id, v_best, 'auto');
    ELSE
      UPDATE broadcast_experiments
         SET status = 'awaiting_approval', note = coalesce(v_note, 'approval'), winner_label = v_best, decided_at = now()
       WHERE id = v_exp.id;
      IF v_exp.created_by IS NOT NULL THEN
        INSERT INTO notifications (account_id, user_id, type, title, body)
        VALUES (v_exp.account_id, v_exp.created_by, 'ab_test',
                left('A/B test ready: ' || v_exp.name, 200),
                CASE WHEN v_note IS NULL THEN 'Version ' || v_best || ' did best. Open Broadcasts to send it to everyone else.'
                     ELSE 'No clear winner. Open Broadcasts to choose which version goes to everyone else.' END);
      END IF;
    END IF;
    v_done := v_done + 1;
  END LOOP;

  -- Tests whose send to everyone else has finished.
  UPDATE broadcast_experiments e
     SET status = 'done'
   WHERE e.status = 'sending_winner'
     AND (e.rest_broadcast_id IS NULL
          OR EXISTS (SELECT 1 FROM broadcasts b WHERE b.id = e.rest_broadcast_id AND b.status IN ('sent', 'failed')));

  RETURN v_done;
END;
$$;
ALTER FUNCTION public.experiment_decide_due() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.experiment_decide_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.experiment_decide_due() TO service_role;

-- Every 5 minutes.
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-ab-decide';
SELECT cron.schedule('metawox-ab-decide', '*/5 * * * *', $$ SELECT public.experiment_decide_due() $$);

-- Check: expect 2, 2, 3, 1
SELECT
  (SELECT count(*) FROM pg_tables WHERE tablename IN ('broadcast_experiments', 'experiment_holdouts')) AS tables,
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'broadcasts' AND column_name IN ('experiment_id', 'variant_label')) AS columns,
  (SELECT count(*) FROM pg_proc WHERE proname IN ('experiment_results', 'experiment_send_winner', 'experiment_decide_due')) AS functions,
  (SELECT count(*) FROM cron.job WHERE jobname = 'metawox-ab-decide') AS schedule;
