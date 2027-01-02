-- ============================================================
-- 125: Lead owner
--
-- Every contact can have a lead owner (contacts.assigned_to): the
-- teammate who looks after it. With "Give new leads an owner" switched
-- on in Teams & routing, leads that arrive on their own (Meta lead
-- forms, webhooks, API, links, comments, new WhatsApp/Instagram/
-- Messenger senders) get an owner straight away from the same rotation
-- as chats (ignoring "online only", so leads at night are not left
-- without an owner). The owner gets a notification (and phone push).
-- A chat from a contact with an owner goes to that owner.
--
-- Owners and admins can give any lead to any teammate; agents can take
-- a lead that has no owner, or hand back their own.
-- The team report counts a lead for its owner.
--
-- Safe to run more than once.
-- ============================================================

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_assigned_to ON contacts(account_id, assigned_to);

ALTER TABLE routing_settings ADD COLUMN IF NOT EXISTS assign_leads BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request',
                  'broadcast_paused', 'ai_limit', 'report_digest', 'lead_assigned'));

-- ------------------------------------------------------------
-- Picks a lead owner: the same rotation (and team) as chats, but anyone
-- in it, online or not. Internal: only the contacts trigger uses it.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pick_lead_owner(p_account_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_team  UUID;
  v_agent UUID;
BEGIN
  SELECT team_id INTO v_team FROM routing_settings WHERE account_id = p_account_id FOR UPDATE;
  SELECT p.user_id INTO v_agent
  FROM profiles p
  LEFT JOIN routing_state rs ON rs.account_id = p_account_id AND rs.user_id = p.user_id
  WHERE p.account_id = p_account_id
    AND p.account_role IN ('owner', 'admin', 'agent')
    AND (v_team IS NULL OR EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = v_team AND tm.user_id = p.user_id))
  ORDER BY rs.last_assigned_at ASC NULLS FIRST, p.user_id
  LIMIT 1;
  IF v_agent IS NOT NULL THEN
    INSERT INTO routing_state (account_id, user_id, last_assigned_at)
    VALUES (p_account_id, v_agent, clock_timestamp())
    ON CONFLICT (account_id, user_id) DO UPDATE SET last_assigned_at = EXCLUDED.last_assigned_at;
  END IF;
  RETURN v_agent;
END;
$$;
ALTER FUNCTION public.pick_lead_owner(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pick_lead_owner(UUID) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Who may own a lead, who may change it, and new leads get an owner
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.contacts_lead_owner()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me UUID := auth.uid();
BEGIN
  IF TG_OP = 'INSERT' AND NEW.assigned_to IS NULL AND v_me IS NULL
     AND EXISTS (SELECT 1 FROM routing_settings r WHERE r.account_id = NEW.account_id AND r.enabled AND r.assign_leads) THEN
    BEGIN
      NEW.assigned_to := pick_lead_owner(NEW.account_id);
    EXCEPTION WHEN OTHERS THEN
      -- Never lose a lead because routing failed.
      RAISE WARNING 'lead owner routing failed for account %: %', NEW.account_id, SQLERRM;
    END;
  END IF;

  IF NEW.assigned_to IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to) THEN
    IF NOT EXISTS (SELECT 1 FROM profiles p
                   WHERE p.user_id = NEW.assigned_to AND p.account_id = NEW.account_id
                     AND p.account_role IN ('owner', 'admin', 'agent')) THEN
      RAISE EXCEPTION 'the lead owner must be a teammate who can work on leads' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND v_me IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
     AND NOT is_account_member(NEW.account_id, 'admin') THEN
    IF NOT ((OLD.assigned_to IS NULL AND NEW.assigned_to = v_me) OR (OLD.assigned_to = v_me AND NEW.assigned_to IS NULL)) THEN
      RAISE EXCEPTION 'only owners and admins can give a lead to someone else' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.contacts_lead_owner() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_contacts_lead_owner ON contacts;
CREATE TRIGGER trg_contacts_lead_owner BEFORE INSERT OR UPDATE OF assigned_to ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.contacts_lead_owner();

-- Tells the new owner. Leads that start as a chat are announced by the
-- chat assignment instead, so nobody gets two notifications.
CREATE OR REPLACE FUNCTION public.notify_lead_assigned()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor TEXT;
  v_who TEXT;
BEGIN
  IF NEW.assigned_to IS NULL THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.assigned_to IS NOT DISTINCT FROM OLD.assigned_to THEN RETURN NULL; END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() = NEW.assigned_to THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' AND coalesce(NEW.lead_source, '') IN ('whatsapp', 'whatsapp_ad', 'instagram', 'messenger', 'website_chat') THEN
    RETURN NULL;
  END IF;
  v_who := coalesce(nullif(btrim(NEW.name), ''), NEW.phone, NEW.email, 'A new lead');
  IF auth.uid() IS NOT NULL THEN
    SELECT full_name INTO v_actor FROM profiles WHERE user_id = auth.uid();
  END IF;
  INSERT INTO notifications (account_id, user_id, type, contact_id, actor_user_id, title, body)
  VALUES (
    NEW.account_id, NEW.assigned_to, 'lead_assigned', NEW.id, auth.uid(),
    'New lead for you',
    left(CASE WHEN v_actor IS NOT NULL THEN v_actor || ' gave you ' || v_who
              ELSE v_who || coalesce(' (' || replace(NEW.lead_source, '_', ' ') || ')', '') || ' is yours to follow up' END, 300)
  );
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'lead notification failed for contact %: %', NEW.id, SQLERRM;
  RETURN NULL;
END;
$$;
ALTER FUNCTION public.notify_lead_assigned() OWNER TO postgres;
DROP TRIGGER IF EXISTS trg_notify_lead_assigned ON contacts;
CREATE TRIGGER trg_notify_lead_assigned AFTER INSERT OR UPDATE OF assigned_to ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.notify_lead_assigned();

-- ------------------------------------------------------------
-- A chat from a contact with an owner goes to that owner
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION auto_assign_conversation(p_conversation_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv  conversations%ROWTYPE;
  v_agent UUID;
BEGIN
  SELECT * INTO v_conv FROM conversations WHERE id = p_conversation_id;
  IF NOT FOUND OR v_conv.assigned_agent_id IS NOT NULL OR v_conv.status = 'closed' THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM routing_settings WHERE account_id = v_conv.account_id AND enabled) THEN
    RETURN NULL;
  END IF;

  SELECT c.assigned_to INTO v_agent
  FROM contacts c
  JOIN profiles p ON p.user_id = c.assigned_to AND p.account_id = c.account_id
  WHERE c.id = v_conv.contact_id AND p.account_role IN ('owner', 'admin', 'agent');

  IF v_agent IS NULL THEN
    v_agent := pick_next_agent(v_conv.account_id);
  END IF;
  IF v_agent IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE conversations
     SET assigned_agent_id = v_agent
   WHERE id = p_conversation_id
     AND assigned_agent_id IS NULL;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN v_agent;
END;
$$;
REVOKE ALL ON FUNCTION auto_assign_conversation(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auto_assign_conversation(UUID) TO service_role;

-- ------------------------------------------------------------
-- Contacts list: filter by lead owner (p_owner: a teammate id, or 'none')
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT);

CREATE OR REPLACE FUNCTION public.filter_contacts_by_tags(
  p_tag_ids UUID[],
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 25,
  p_offset INT DEFAULT 0,
  p_phone_pattern TEXT DEFAULT NULL,
  p_disposition_id UUID DEFAULT NULL,
  p_touched TEXT DEFAULT NULL,
  p_follow_up TEXT DEFAULT NULL,
  p_day_start TIMESTAMPTZ DEFAULT NULL,
  p_day_end TIMESTAMPTZ DEFAULT NULL,
  p_lead_source TEXT DEFAULT NULL,
  p_company_id UUID DEFAULT NULL,
  p_field_filters JSONB DEFAULT NULL,
  p_channel TEXT DEFAULT NULL,
  p_owner TEXT DEFAULT NULL           -- a teammate's user id, or 'none'
)
RETURNS TABLE (contact contacts, total_count BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH matched AS (
    SELECT c.id, c.created_at
    FROM contacts c
    WHERE (
        p_tag_ids IS NULL OR cardinality(p_tag_ids) = 0
        OR EXISTS (SELECT 1 FROM contact_tags ct WHERE ct.contact_id = c.id AND ct.tag_id = ANY(p_tag_ids))
      )
      AND (
        p_search IS NULL
        OR c.name ILIKE '%' || p_search || '%'
        OR c.phone ILIKE '%' || p_search || '%'
        OR c.email ILIKE '%' || p_search || '%'
        OR c.instagram_username ILIKE '%' || p_search || '%'
      )
      AND (p_phone_pattern IS NULL OR c.phone_normalized LIKE p_phone_pattern)
      AND (p_disposition_id IS NULL OR c.disposition_id = p_disposition_id)
      AND (p_touched IS NULL
           OR (p_touched = 'touched' AND c.first_touched_at IS NOT NULL)
           OR (p_touched = 'untouched' AND c.first_touched_at IS NULL))
      AND (p_follow_up IS NULL
           OR (p_follow_up = 'none' AND c.next_follow_up_at IS NULL)
           OR (p_follow_up = 'overdue' AND c.next_follow_up_at < NOW())
           OR (p_follow_up = 'today' AND c.next_follow_up_at >= NOW() AND c.next_follow_up_at < COALESCE(p_day_end, NOW() + INTERVAL '1 day'))
           OR (p_follow_up = 'upcoming' AND c.next_follow_up_at >= COALESCE(p_day_end, NOW() + INTERVAL '1 day')))
      AND (p_lead_source IS NULL OR c.lead_source = p_lead_source)
      AND (p_company_id IS NULL OR c.company_id = p_company_id)
      AND (p_field_filters IS NULL OR contact_matches_field_filters(c.id, p_field_filters))
      AND (p_channel IS NULL
           OR (p_channel = 'whatsapp' AND btrim(coalesce(c.phone, '')) <> '')
           OR (p_channel = 'instagram' AND c.instagram_id IS NOT NULL)
           OR (p_channel = 'messenger' AND c.messenger_id IS NOT NULL))
      AND (p_owner IS NULL
           OR (p_owner = 'none' AND c.assigned_to IS NULL)
           OR (p_owner ~* '^[0-9a-f-]{36}$' AND c.assigned_to = p_owner::uuid))
  ),
  page AS (
    SELECT id, count(*) OVER() AS total_count
    FROM matched
    ORDER BY created_at DESC, id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT c AS contact, page.total_count
  FROM page
  JOIN contacts c ON c.id = page.id
  ORDER BY c.created_at DESC, c.id;
$$;

ALTER FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- Team report: a lead counts for its owner
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_team(p_from DATE, p_to DATE, p_tz TEXT DEFAULT 'UTC')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID;
  v_me UUID := auth.uid();
  v_manager BOOLEAN;
  w RECORD;
  v_currency TEXT;
  v_target INTEGER;
  v_result JSONB;
BEGIN
  SELECT p.account_id INTO v_account FROM profiles p WHERE p.user_id = v_me;
  IF v_account IS NULL THEN
    RAISE EXCEPTION 'caller is not a member of an account' USING ERRCODE = '42501';
  END IF;
  v_manager := is_account_member(v_account, 'admin');
  SELECT * INTO w FROM report_window(p_from, p_to, p_tz);
  SELECT coalesce(a.default_currency, 'INR'), coalesce(a.reply_target_minutes, 5)
    INTO v_currency, v_target
    FROM accounts a WHERE a.id = v_account;

  WITH members AS (
    SELECT p.id AS profile_id, p.user_id, p.full_name, p.avatar_url, p.account_role::text AS role
    FROM profiles p
    WHERE p.account_id = v_account AND (v_manager OR p.user_id = v_me)
  ),
  msgs AS (
    SELECT m.id, m.conversation_id, m.sender_type, m.sender_id, m.ai_generated, m.status, m.created_at
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = v_account
      AND m.created_at >= w.start_at - interval '1 day'
      AND m.created_at < w.end_at
  ),
  streams AS (
    SELECT conversation_id, created_at, sender_type = 'customer' AS is_customer,
           lag(sender_type = 'customer') OVER (PARTITION BY conversation_id ORDER BY created_at, id) AS prev_customer
    FROM msgs
    WHERE sender_type = 'customer' OR (sender_type = 'agent' AND status <> 'failed')
  ),
  -- Each time a customer starts waiting, who answered and how long it took.
  turns AS (
    SELECT r.sender_id AS agent, extract(epoch FROM r.created_at - s.created_at) / 60.0 AS minutes
    FROM streams s
    CROSS JOIN LATERAL (
      SELECT m2.sender_id, m2.created_at
      FROM msgs m2
      WHERE m2.conversation_id = s.conversation_id
        AND m2.created_at > s.created_at
        AND m2.sender_type = 'agent' AND m2.status <> 'failed'
      ORDER BY m2.created_at, m2.id
      LIMIT 1
    ) r
    WHERE s.is_customer AND s.prev_customer IS NOT TRUE
      AND s.created_at >= w.start_at AND s.created_at < w.end_at
  ),
  -- Who looks after each contact: the agent on its latest chat, its lead owner, or whoever set its follow-up.
  keepers AS (
    SELECT c.id AS contact_id, c.first_touched_at, c.next_follow_up_at, c.disposition_id,
           coalesce(cv.assigned_agent_id, c.assigned_to, c.follow_up_set_by) AS agent
    FROM contacts c
    LEFT JOIN LATERAL (
      SELECT x.assigned_agent_id FROM conversations x
      WHERE x.contact_id = c.id
      ORDER BY x.last_message_at DESC NULLS LAST
      LIMIT 1
    ) cv ON TRUE
    WHERE c.account_id = v_account
      AND (c.next_follow_up_at IS NOT NULL OR c.first_touched_at IS NULL)
  ),
  closed_dispositions AS (
    SELECT id, lower(label) IN ('converted', 'won', 'closed won', 'sale', 'sold', 'order placed') AS is_win
    FROM lead_dispositions WHERE account_id = v_account AND is_closed
  ),
  events AS (
    SELECT e.actor_user_id AS agent, e.kind, e.detail
    FROM contact_events e
    WHERE e.account_id = v_account AND e.created_at >= w.start_at AND e.created_at < w.end_at
      AND e.kind IN ('follow_up', 'disposition') AND e.actor_user_id IS NOT NULL
  ),
  stats AS (
    SELECT mb.user_id,
      (SELECT count(*) FROM conversations c
        WHERE c.account_id = v_account AND c.assigned_agent_id = mb.user_id AND c.status <> 'closed') AS open_chats,
      (SELECT count(*) FROM conversations c
        WHERE c.account_id = v_account AND c.assigned_agent_id = mb.user_id
          AND c.created_at >= w.start_at AND c.created_at < w.end_at) AS new_chats,
      (SELECT count(*) FROM msgs m
        WHERE m.sender_type = 'agent' AND m.sender_id = mb.user_id AND m.status <> 'failed'
          AND m.created_at >= w.start_at) AS replies,
      (SELECT count(*) FROM turns t WHERE t.agent = mb.user_id) AS answered,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes) FROM turns t WHERE t.agent = mb.user_id) AS median_minutes,
      (SELECT count(*) FROM turns t WHERE t.agent = mb.user_id AND t.minutes > v_target) AS over_target,
      (SELECT count(*) FROM keepers o WHERE o.agent = mb.user_id AND o.first_touched_at IS NULL) AS untouched,
      (SELECT count(*) FROM keepers o
        WHERE o.agent = mb.user_id AND o.next_follow_up_at >= w.start_at AND o.next_follow_up_at < least(w.end_at, now())) AS follow_ups_due,
      (SELECT count(*) FROM keepers o
        WHERE o.agent = mb.user_id AND o.next_follow_up_at < now()
          AND (o.disposition_id IS NULL OR o.disposition_id NOT IN (SELECT id FROM closed_dispositions))) AS follow_ups_overdue,
      (SELECT count(*) FROM events e WHERE e.agent = mb.user_id AND e.kind = 'follow_up' AND e.detail ->> 'at' IS NOT NULL) AS follow_ups_set,
      (SELECT count(*) FROM events e WHERE e.agent = mb.user_id AND e.kind = 'disposition' AND e.detail ->> 'to' IS NOT NULL) AS outcomes,
      (SELECT count(*) FROM events e
        WHERE e.agent = mb.user_id AND e.kind = 'disposition'
          AND lower(e.detail ->> 'to') IN ('converted', 'won', 'closed won', 'sale', 'sold', 'order placed')) AS converted,
      (SELECT count(*) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'won'
          AND d.closed_at >= w.start_at AND d.closed_at < w.end_at) AS deals_won,
      (SELECT coalesce(sum(d.value), 0) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'won'
          AND d.closed_at >= w.start_at AND d.closed_at < w.end_at
          AND coalesce(d.currency, v_currency) = v_currency) AS won_value,
      (SELECT count(*) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'lost'
          AND d.closed_at >= w.start_at AND d.closed_at < w.end_at) AS deals_lost,
      (SELECT coalesce(sum(d.value), 0) FROM deals d
        WHERE d.account_id = v_account AND d.assigned_to = mb.profile_id AND d.status = 'open'
          AND coalesce(d.currency, v_currency) = v_currency) AS open_value,
      (SELECT count(*) FROM whatsapp_calls k
        WHERE k.account_id = v_account AND k.agent_id = mb.user_id
          AND coalesce(k.started_at, k.created_at) >= w.start_at AND coalesce(k.started_at, k.created_at) < w.end_at) AS calls,
      (SELECT coalesce(sum(k.duration_sec), 0) / 60.0 FROM whatsapp_calls k
        WHERE k.account_id = v_account AND k.agent_id = mb.user_id
          AND coalesce(k.started_at, k.created_at) >= w.start_at AND coalesce(k.started_at, k.created_at) < w.end_at) AS call_minutes
    FROM members mb
  )
  SELECT jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'currency', v_currency,
    'replyTargetMinutes', v_target,
    'manager', v_manager,
    'members', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'userId', mb.user_id, 'name', mb.full_name, 'avatarUrl', mb.avatar_url, 'role', mb.role,
        'openChats', s.open_chats, 'newChats', s.new_chats, 'replies', s.replies,
        'answered', s.answered, 'medianMinutes', round(s.median_minutes::numeric, 1), 'overTarget', s.over_target,
        'untouched', s.untouched, 'followUpsDue', s.follow_ups_due, 'followUpsOverdue', s.follow_ups_overdue,
        'followUpsSet', s.follow_ups_set, 'outcomes', s.outcomes, 'converted', s.converted,
        'dealsWon', s.deals_won, 'wonValue', s.won_value, 'dealsLost', s.deals_lost, 'openValue', s.open_value,
        'calls', s.calls, 'callMinutes', round(s.call_minutes, 1)
      ) ORDER BY s.won_value DESC, s.deals_won DESC, s.replies DESC, mb.full_name NULLS LAST)
      FROM members mb JOIN stats s ON s.user_id = mb.user_id
    ), '[]'::jsonb),
    'teams', CASE WHEN v_manager THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name,
        'memberIds', coalesce((SELECT jsonb_agg(tm.user_id) FROM team_members tm WHERE tm.team_id = t.id), '[]'::jsonb),
        'medianMinutes', (
          SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY tr.minutes)::numeric, 1)
          FROM turns tr JOIN team_members tm ON tm.user_id = tr.agent AND tm.team_id = t.id
        )
      ) ORDER BY t.name)
      FROM teams t WHERE t.account_id = v_account
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'unassigned', CASE WHEN v_manager THEN jsonb_build_object(
      'openChats', (SELECT count(*) FROM conversations c
                     WHERE c.account_id = v_account AND c.assigned_agent_id IS NULL AND c.status <> 'closed'),
      'untouched', (SELECT count(*) FROM keepers o WHERE o.agent IS NULL AND o.first_touched_at IS NULL),
      'followUpsOverdue', (SELECT count(*) FROM keepers o
                            WHERE o.agent IS NULL AND o.next_follow_up_at < now()
                              AND (o.disposition_id IS NULL OR o.disposition_id NOT IN (SELECT id FROM closed_dispositions)))
    ) END,
    'ai', CASE WHEN v_manager THEN jsonb_build_object(
      'replies', (SELECT count(*) FROM msgs m WHERE m.ai_generated AND m.status <> 'failed' AND m.created_at >= w.start_at)
    ) END
  ) INTO v_result;

  RETURN v_result;
END;
$$;
ALTER FUNCTION public.report_team(DATE, DATE, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_team(DATE, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_team(DATE, DATE, TEXT) TO authenticated;

-- Check: expect 1, 1, 2, 1
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'contacts' AND column_name = 'assigned_to') AS lead_owner,
  (SELECT count(*) FROM information_schema.columns WHERE table_name = 'routing_settings' AND column_name = 'assign_leads') AS lead_routing,
  (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_contacts_lead_owner', 'trg_notify_lead_assigned')) AS triggers,
  (SELECT count(*) FROM pg_proc WHERE proname = 'filter_contacts_by_tags') AS filter_fn;
