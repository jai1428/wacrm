-- 080: lead tracking - disposition, touched/untouched, next follow-up,
-- lead source and a history timeline for every contact.
--
-- History and "touched" are recorded by triggers, so every way a lead is
-- worked (inbox, contact page, API, automations) is captured the same way.
-- A lead is "touched" once a teammate replies, adds a note, or sets a
-- disposition or follow-up. Bot and automation messages don't count.

-- ------------------------------------------------------------
-- Dispositions (each workspace edits its own list)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lead_dispositions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  label       TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 40),
  color       TEXT NOT NULL DEFAULT 'gray',
  position    INTEGER NOT NULL DEFAULT 0,
  -- Closed outcomes (won / lost): no follow-up needed.
  is_closed   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, label)
);

ALTER TABLE lead_dispositions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lead_dispositions_select ON lead_dispositions;
DROP POLICY IF EXISTS lead_dispositions_write ON lead_dispositions;
CREATE POLICY lead_dispositions_select ON lead_dispositions FOR SELECT USING (is_account_member(account_id));
CREATE POLICY lead_dispositions_write ON lead_dispositions FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

CREATE OR REPLACE FUNCTION seed_lead_dispositions(p_account_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO lead_dispositions (account_id, label, color, position, is_closed)
  VALUES
    (p_account_id, 'New', 'blue', 1, FALSE),
    (p_account_id, 'Interested', 'green', 2, FALSE),
    (p_account_id, 'Call back', 'amber', 3, FALSE),
    (p_account_id, 'Not reachable', 'gray', 4, FALSE),
    (p_account_id, 'Not interested', 'red', 5, TRUE),
    (p_account_id, 'Converted', 'emerald', 6, TRUE),
    (p_account_id, 'Wrong number', 'gray', 7, TRUE)
  ON CONFLICT (account_id, label) DO NOTHING;
$$;
REVOKE ALL ON FUNCTION seed_lead_dispositions(UUID) FROM PUBLIC;

SELECT seed_lead_dispositions(id) FROM accounts;

CREATE OR REPLACE FUNCTION accounts_seed_dispositions() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM seed_lead_dispositions(NEW.id);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_accounts_seed_dispositions ON accounts;
CREATE TRIGGER trg_accounts_seed_dispositions
  AFTER INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION accounts_seed_dispositions();

-- ------------------------------------------------------------
-- Lead fields on contacts
-- ------------------------------------------------------------
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS disposition_id UUID REFERENCES lead_dispositions(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS disposition_at TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS next_follow_up_at TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS follow_up_note TEXT CHECK (follow_up_note IS NULL OR char_length(follow_up_note) <= 500);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS follow_up_set_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS follow_up_notified_at TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS first_touched_at TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_touched_at TIMESTAMPTZ;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lead_source TEXT CHECK (lead_source IS NULL OR char_length(lead_source) <= 80);

CREATE INDEX IF NOT EXISTS idx_contacts_follow_up ON contacts(account_id, next_follow_up_at) WHERE next_follow_up_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_disposition ON contacts(account_id, disposition_id);
CREATE INDEX IF NOT EXISTS idx_contacts_untouched ON contacts(account_id, created_at) WHERE first_touched_at IS NULL;

-- Existing leads someone has already replied to count as touched.
UPDATE contacts c
   SET first_touched_at = t.first_at, last_touched_at = t.last_at
  FROM (
    SELECT cv.contact_id, MIN(m.created_at) AS first_at, MAX(m.created_at) AS last_at
    FROM messages m JOIN conversations cv ON cv.id = m.conversation_id
    WHERE m.sender_type = 'agent'
    GROUP BY cv.contact_id
  ) t
 WHERE t.contact_id = c.id AND c.first_touched_at IS NULL;

-- Where a lead came from, when nothing set it: a Click-to-WhatsApp ad,
-- a WhatsApp message (server), or added by a teammate.
UPDATE contacts SET lead_source = CASE WHEN referral_source IS NOT NULL THEN 'whatsapp_ad' ELSE 'whatsapp' END
 WHERE lead_source IS NULL;

-- ------------------------------------------------------------
-- History
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contact_events (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id     UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  actor_user_id  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  kind           TEXT NOT NULL,
  detail         JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contact_events_contact ON contact_events(contact_id, created_at DESC);

ALTER TABLE contact_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS contact_events_select ON contact_events;
CREATE POLICY contact_events_select ON contact_events FOR SELECT USING (is_account_member(account_id));
-- Written only by the triggers below (SECURITY DEFINER).

CREATE OR REPLACE FUNCTION log_contact_event(p_account UUID, p_contact UUID, p_kind TEXT, p_detail JSONB)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO contact_events (account_id, contact_id, actor_user_id, kind, detail)
  VALUES (p_account, p_contact, auth.uid(), p_kind, COALESCE(p_detail, '{}'::jsonb));
$$;
REVOKE ALL ON FUNCTION log_contact_event(UUID, UUID, TEXT, JSONB) FROM PUBLIC;

-- Contacts: source on insert; disposition / follow-up changes; touch.
CREATE OR REPLACE FUNCTION contacts_lead_before() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.lead_source IS NULL THEN
      NEW.lead_source := CASE
        WHEN NEW.referral_source IS NOT NULL THEN 'whatsapp_ad'
        WHEN auth.uid() IS NULL THEN 'whatsapp'
        ELSE 'manual'
      END;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.disposition_id IS DISTINCT FROM OLD.disposition_id THEN
    NEW.disposition_at := NOW();
    IF auth.uid() IS NOT NULL THEN
      NEW.first_touched_at := COALESCE(OLD.first_touched_at, NOW());
      NEW.last_touched_at := NOW();
    END IF;
  END IF;
  IF NEW.next_follow_up_at IS DISTINCT FROM OLD.next_follow_up_at THEN
    NEW.follow_up_notified_at := NULL;
    NEW.follow_up_set_by := COALESCE(auth.uid(), NEW.follow_up_set_by);
    IF auth.uid() IS NOT NULL THEN
      NEW.first_touched_at := COALESCE(OLD.first_touched_at, NOW());
      NEW.last_touched_at := NOW();
    END IF;
  END IF;
  -- A later ad click fills the source only if nothing better is known.
  IF NEW.referral_source IS NOT NULL AND OLD.referral_source IS NULL AND OLD.lead_source IN ('whatsapp', 'manual') THEN
    NEW.lead_source := 'whatsapp_ad';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_contacts_lead_before ON contacts;
CREATE TRIGGER trg_contacts_lead_before
  BEFORE INSERT OR UPDATE ON contacts FOR EACH ROW EXECUTE FUNCTION contacts_lead_before();

CREATE OR REPLACE FUNCTION contacts_lead_after() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_from TEXT;
  v_to   TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM log_contact_event(NEW.account_id, NEW.id, 'created',
      jsonb_build_object('source', NEW.lead_source, 'ad', NEW.referral_source ->> 'headline'));
    RETURN NEW;
  END IF;
  IF NEW.disposition_id IS DISTINCT FROM OLD.disposition_id THEN
    SELECT label INTO v_from FROM lead_dispositions WHERE id = OLD.disposition_id;
    SELECT label INTO v_to FROM lead_dispositions WHERE id = NEW.disposition_id;
    PERFORM log_contact_event(NEW.account_id, NEW.id, 'disposition', jsonb_build_object('from', v_from, 'to', v_to));
  END IF;
  IF NEW.next_follow_up_at IS DISTINCT FROM OLD.next_follow_up_at
     OR NEW.follow_up_note IS DISTINCT FROM OLD.follow_up_note THEN
    PERFORM log_contact_event(NEW.account_id, NEW.id, 'follow_up',
      jsonb_build_object('at', NEW.next_follow_up_at, 'note', NEW.follow_up_note));
  END IF;
  IF NEW.referral_source IS NOT NULL AND OLD.referral_source IS DISTINCT FROM NEW.referral_source THEN
    PERFORM log_contact_event(NEW.account_id, NEW.id, 'ad_click',
      jsonb_build_object('ad', NEW.referral_source ->> 'headline'));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_contacts_lead_after ON contacts;
CREATE TRIGGER trg_contacts_lead_after
  AFTER INSERT OR UPDATE ON contacts FOR EACH ROW EXECUTE FUNCTION contacts_lead_after();

-- Notes: history + touch.
CREATE OR REPLACE FUNCTION contact_notes_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_account UUID;
BEGIN
  UPDATE contacts
     SET first_touched_at = COALESCE(first_touched_at, NOW()), last_touched_at = NOW()
   WHERE id = NEW.contact_id
  RETURNING account_id INTO v_account;
  IF v_account IS NOT NULL THEN
    PERFORM log_contact_event(v_account, NEW.contact_id, 'note', jsonb_build_object('text', left(NEW.note_text, 200)));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_contact_notes_lead ON contact_notes;
CREATE TRIGGER trg_contact_notes_lead
  AFTER INSERT ON contact_notes FOR EACH ROW EXECUTE FUNCTION contact_notes_lead();

-- Tags: history.
CREATE OR REPLACE FUNCTION contact_tags_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_account UUID;
  v_tag     TEXT;
  v_contact UUID := COALESCE(NEW.contact_id, OLD.contact_id);
BEGIN
  SELECT account_id INTO v_account FROM contacts WHERE id = v_contact;
  SELECT name INTO v_tag FROM tags WHERE id = COALESCE(NEW.tag_id, OLD.tag_id);
  IF v_account IS NOT NULL THEN
    PERFORM log_contact_event(v_account, v_contact,
      CASE WHEN TG_OP = 'INSERT' THEN 'tag_added' ELSE 'tag_removed' END,
      jsonb_build_object('tag', v_tag));
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
DROP TRIGGER IF EXISTS trg_contact_tags_lead ON contact_tags;
CREATE TRIGGER trg_contact_tags_lead
  AFTER INSERT OR DELETE ON contact_tags FOR EACH ROW EXECUTE FUNCTION contact_tags_lead();

-- Assignment: history.
CREATE OR REPLACE FUNCTION conversations_lead_assign() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_name TEXT;
BEGIN
  IF NEW.assigned_agent_id IS DISTINCT FROM OLD.assigned_agent_id THEN
    SELECT full_name INTO v_name FROM profiles WHERE user_id = NEW.assigned_agent_id;
    PERFORM log_contact_event(NEW.account_id, NEW.contact_id, 'assigned',
      jsonb_build_object('to', CASE WHEN NEW.assigned_agent_id IS NULL THEN NULL ELSE COALESCE(v_name, 'a teammate') END));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_conversations_lead_assign ON conversations;
CREATE TRIGGER trg_conversations_lead_assign
  AFTER UPDATE OF assigned_agent_id ON conversations FOR EACH ROW EXECUTE FUNCTION conversations_lead_assign();

-- Teammate messages: touch, and the first reply goes in the history.
CREATE OR REPLACE FUNCTION messages_lead_touch() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_contact UUID;
  v_account UUID;
  v_first   TIMESTAMPTZ;
BEGIN
  IF NEW.sender_type <> 'agent' THEN
    RETURN NEW;
  END IF;
  SELECT cv.contact_id, cv.account_id, c.first_touched_at
    INTO v_contact, v_account, v_first
    FROM conversations cv JOIN contacts c ON c.id = cv.contact_id
   WHERE cv.id = NEW.conversation_id;
  IF v_contact IS NULL THEN
    RETURN NEW;
  END IF;
  UPDATE contacts
     SET first_touched_at = COALESCE(first_touched_at, NOW()), last_touched_at = NOW()
   WHERE id = v_contact;
  IF v_first IS NULL THEN
    PERFORM log_contact_event(v_account, v_contact, 'first_reply', '{}'::jsonb);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_messages_lead_touch ON messages;
CREATE TRIGGER trg_messages_lead_touch
  AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION messages_lead_touch();

-- ------------------------------------------------------------
-- Follow-up reminders (run every 5 minutes by the scheduler, #45)
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due'));

-- Notifies whoever owns each due follow-up: the agent assigned to the
-- chat, else whoever set the follow-up, else the workspace owner.
CREATE OR REPLACE FUNCTION notify_due_follow_ups()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_count INTEGER;
BEGIN
  WITH due AS (
    SELECT c.id, c.account_id, c.name, c.phone, c.follow_up_note,
           COALESCE(cv.assigned_agent_id, c.follow_up_set_by, a.owner_user_id) AS notify_user,
           cv.id AS conversation_id
      FROM contacts c
      JOIN accounts a ON a.id = c.account_id
      LEFT JOIN conversations cv ON cv.contact_id = c.id
     WHERE c.next_follow_up_at IS NOT NULL
       AND c.next_follow_up_at <= NOW()
       AND c.follow_up_notified_at IS NULL
     LIMIT 500
  ), marked AS (
    UPDATE contacts c SET follow_up_notified_at = NOW()
      FROM due WHERE c.id = due.id
    RETURNING due.*
  )
  INSERT INTO notifications (account_id, user_id, type, conversation_id, contact_id, title, body)
  SELECT account_id, notify_user, 'follow_up_due', conversation_id, id,
         'Follow up with ' || COALESCE(NULLIF(name, ''), phone),
         COALESCE(NULLIF(follow_up_note, ''), 'Follow-up is due now.')
    FROM marked
   WHERE notify_user IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION notify_due_follow_ups() FROM PUBLIC;

SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-follow-up-reminders';
SELECT cron.schedule('metawox-follow-up-reminders', '*/5 * * * *', $$ SELECT public.notify_due_follow_ups() $$);

-- ------------------------------------------------------------
-- Contact list filter: lead filters alongside tags
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT);

CREATE OR REPLACE FUNCTION public.filter_contacts_by_tags(
  p_tag_ids UUID[],
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 25,
  p_offset INT DEFAULT 0,
  p_phone_pattern TEXT DEFAULT NULL,
  p_disposition_id UUID DEFAULT NULL,
  p_touched TEXT DEFAULT NULL,        -- 'touched' | 'untouched'
  p_follow_up TEXT DEFAULT NULL,      -- 'overdue' (before now) | 'today' (later today) | 'upcoming' (from tomorrow) | 'none'
  p_day_start TIMESTAMPTZ DEFAULT NULL,
  p_day_end TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (contact contacts, total_count BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH matched AS (
    SELECT DISTINCT c.id, c.created_at
    FROM contacts c
    JOIN contact_tags ct ON ct.contact_id = c.id
    WHERE ct.tag_id = ANY(p_tag_ids)
      AND (
        p_search IS NULL
        OR c.name ILIKE '%' || p_search || '%'
        OR c.phone ILIKE '%' || p_search || '%'
        OR c.email ILIKE '%' || p_search || '%'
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

ALTER FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM anon;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
