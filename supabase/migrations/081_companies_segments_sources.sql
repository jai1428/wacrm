-- Companies, saved segments and lead-source reporting (roadmap #17).
--
-- * companies: one record per company in a workspace. contacts.company
--   (the text field forms, imports and the API already use) stays the
--   way people type it; a trigger links each contact to its company
--   record, creating the company when the name is new.
-- * contact_segments: named, saved contact filters, used on the
--   Contacts page and as a broadcast audience.
-- * Short-link attribution: when a new lead's first message is the
--   pre-filled message of one of the workspace's short links, the
--   contact is credited to that link.
-- * lead_source_report(): new leads by source, link and ad.

-- ------------------------------------------------------------
-- Companies
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  website     TEXT CHECK (website IS NULL OR char_length(website) <= 300),
  industry    TEXT CHECK (industry IS NULL OR char_length(industry) <= 80),
  size        TEXT CHECK (size IS NULL OR char_length(size) <= 40),
  city        TEXT CHECK (city IS NULL OR char_length(city) <= 80),
  notes       TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000),
  created_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_companies_account_name ON companies(account_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS idx_companies_account ON companies(account_id, name);

ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS companies_select ON companies;
DROP POLICY IF EXISTS companies_insert ON companies;
DROP POLICY IF EXISTS companies_update ON companies;
DROP POLICY IF EXISTS companies_delete ON companies;
CREATE POLICY companies_select ON companies FOR SELECT USING (is_account_member(account_id));
CREATE POLICY companies_insert ON companies FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY companies_update ON companies FOR UPDATE USING (is_account_member(account_id, 'agent'));
CREATE POLICY companies_delete ON companies FOR DELETE USING (is_account_member(account_id, 'admin'));

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES companies(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_company ON contacts(company_id) WHERE company_id IS NOT NULL;

-- Finds the workspace's company with this name, creating it if needed.
-- Only the contacts trigger calls it.
CREATE OR REPLACE FUNCTION company_for_name(p_account_id UUID, p_name TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_name TEXT := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_id   UUID;
BEGIN
  IF v_name = '' OR p_account_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT id INTO v_id FROM companies
   WHERE account_id = p_account_id AND lower(btrim(name)) = lower(v_name);
  IF v_id IS NULL THEN
    INSERT INTO companies(account_id, name, created_by)
    VALUES (p_account_id, v_name, auth.uid())
    ON CONFLICT (account_id, lower(btrim(name))) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT id INTO v_id FROM companies
       WHERE account_id = p_account_id AND lower(btrim(name)) = lower(v_name);
    END IF;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION company_for_name(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION company_for_name(UUID, TEXT) FROM anon, authenticated;

-- Keeps contacts.company (text) and contacts.company_id in step.
CREATE OR REPLACE FUNCTION contacts_company_sync() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_name TEXT;
  v_acct UUID;
  v_id_changed   BOOLEAN := TG_OP = 'INSERT' OR NEW.company_id IS DISTINCT FROM OLD.company_id;
  v_text_changed BOOLEAN := TG_OP = 'INSERT' OR NEW.company IS DISTINCT FROM OLD.company;
BEGIN
  IF v_id_changed AND NEW.company_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NOT v_text_changed OR NEW.company IS NULL) THEN
    -- A company was picked: copy its name.
    SELECT name, account_id INTO v_name, v_acct FROM companies WHERE id = NEW.company_id;
    IF v_acct IS DISTINCT FROM NEW.account_id THEN
      RAISE EXCEPTION 'Company belongs to another workspace' USING ERRCODE = '42501';
    END IF;
    NEW.company := v_name;
  ELSIF v_text_changed THEN
    IF NEW.company IS NULL OR btrim(NEW.company) = '' THEN
      NEW.company := NULL;
      NEW.company_id := NULL;
    ELSE
      NEW.company_id := company_for_name(NEW.account_id, NEW.company);
    END IF;
  ELSIF v_id_changed AND NEW.company_id IS NULL THEN
    NEW.company := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_contacts_company_sync ON contacts;
CREATE TRIGGER trg_contacts_company_sync
  BEFORE INSERT OR UPDATE OF company, company_id ON contacts
  FOR EACH ROW EXECUTE FUNCTION contacts_company_sync();

-- Renaming a company renames it on its contacts; deleting one clears it.
CREATE OR REPLACE FUNCTION companies_propagate() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := NOW();
    IF NEW.name IS DISTINCT FROM OLD.name THEN
      NEW.name := left(regexp_replace(btrim(NEW.name), '\s+', ' ', 'g'), 120);
    END IF;
    RETURN NEW;
  END IF;
  -- DELETE
  UPDATE contacts SET company_id = NULL WHERE company_id = OLD.id;
  RETURN OLD;
END;
$$;
CREATE OR REPLACE FUNCTION companies_after_rename() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE contacts SET company = NEW.name WHERE company_id = NEW.id AND company IS DISTINCT FROM NEW.name;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_companies_before ON companies;
CREATE TRIGGER trg_companies_before
  BEFORE UPDATE OR DELETE ON companies
  FOR EACH ROW EXECUTE FUNCTION companies_propagate();
DROP TRIGGER IF EXISTS trg_companies_after_rename ON companies;
CREATE TRIGGER trg_companies_after_rename
  AFTER UPDATE OF name ON companies
  FOR EACH ROW EXECUTE FUNCTION companies_after_rename();

-- Backfill: one company per distinct name already typed on contacts.
INSERT INTO companies(account_id, name)
SELECT DISTINCT ON (account_id, lower(btrim(regexp_replace(company, '\s+', ' ', 'g'))))
       account_id, left(btrim(regexp_replace(company, '\s+', ' ', 'g')), 120)
  FROM contacts
 WHERE account_id IS NOT NULL AND company IS NOT NULL AND btrim(company) <> ''
ON CONFLICT (account_id, lower(btrim(name))) DO NOTHING;

UPDATE contacts c
   SET company_id = co.id
  FROM companies co
 WHERE c.company_id IS NULL
   AND c.company IS NOT NULL
   AND co.account_id = c.account_id
   AND lower(co.name) = lower(btrim(regexp_replace(c.company, '\s+', ' ', 'g')));

-- ------------------------------------------------------------
-- Saved segments
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contact_segments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  filters     JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(filters) = 'object' AND pg_column_size(filters) <= 8000),
  shared      BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contact_segments_account ON contact_segments(account_id, name);

ALTER TABLE contact_segments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS contact_segments_select ON contact_segments;
DROP POLICY IF EXISTS contact_segments_insert ON contact_segments;
DROP POLICY IF EXISTS contact_segments_update ON contact_segments;
DROP POLICY IF EXISTS contact_segments_delete ON contact_segments;
CREATE POLICY contact_segments_select ON contact_segments FOR SELECT
  USING (is_account_member(account_id) AND (shared OR created_by = auth.uid()));
CREATE POLICY contact_segments_insert ON contact_segments FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent') AND created_by = auth.uid());
CREATE POLICY contact_segments_update ON contact_segments FOR UPDATE
  USING (is_account_member(account_id, 'agent') AND (created_by = auth.uid() OR is_account_member(account_id, 'admin')));
CREATE POLICY contact_segments_delete ON contact_segments FOR DELETE
  USING (is_account_member(account_id, 'agent') AND (created_by = auth.uid() OR is_account_member(account_id, 'admin')));

-- ------------------------------------------------------------
-- Short-link attribution
-- ------------------------------------------------------------
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS lead_link_id UUID REFERENCES wa_links(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_lead_link ON contacts(lead_link_id) WHERE lead_link_id IS NOT NULL;

CREATE OR REPLACE FUNCTION norm_chat_text(p TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')))
$$;

-- The first message from a lead who came through a short link is
-- usually that link's pre-filled text (sometimes with words added).
-- Credits the contact to the matching link; when several links share
-- the text, the one opened most recently wins.
CREATE OR REPLACE FUNCTION messages_link_attribution() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_contact contacts%ROWTYPE;
  v_text    TEXT;
  v_link    wa_links%ROWTYPE;
BEGIN
  IF NEW.sender_type <> 'customer' OR NEW.content_text IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.* INTO v_contact
    FROM conversations cv JOIN contacts c ON c.id = cv.contact_id
   WHERE cv.id = NEW.conversation_id;
  IF v_contact.id IS NULL
     OR v_contact.lead_link_id IS NOT NULL
     OR v_contact.lead_source IS DISTINCT FROM 'whatsapp'
     OR v_contact.created_at < NOW() - INTERVAL '1 day' THEN
    RETURN NEW;
  END IF;
  -- Only the lead's first message counts.
  IF EXISTS (
    SELECT 1 FROM messages m JOIN conversations cv ON cv.id = m.conversation_id
     WHERE cv.contact_id = v_contact.id AND m.sender_type = 'customer' AND m.id <> NEW.id
  ) THEN
    RETURN NEW;
  END IF;
  v_text := norm_chat_text(NEW.content_text);
  IF v_text = '' THEN
    RETURN NEW;
  END IF;
  SELECT l.* INTO v_link
    FROM wa_links l
   WHERE l.account_id = v_contact.account_id
     AND norm_chat_text(l.message) <> ''
     AND (v_text = norm_chat_text(l.message) OR v_text LIKE norm_chat_text(l.message) || '%')
   ORDER BY (v_text = norm_chat_text(l.message)) DESC, l.last_click_at DESC NULLS LAST, l.created_at DESC
   LIMIT 1;
  IF v_link.id IS NULL THEN
    RETURN NEW;
  END IF;
  UPDATE contacts SET lead_source = 'link', lead_link_id = v_link.id WHERE id = v_contact.id;
  PERFORM log_contact_event(v_contact.account_id, v_contact.id, 'link',
    jsonb_build_object('label', v_link.label, 'slug', v_link.slug));
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_messages_link_attribution ON messages;
CREATE TRIGGER trg_messages_link_attribution
  AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION messages_link_attribution();

-- ------------------------------------------------------------
-- Lead-source report: new leads since p_since, by source, link and ad
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.lead_source_report(p_since TIMESTAMPTZ)
RETURNS TABLE (source TEXT, link_id UUID, link_label TEXT, ad_headline TEXT, leads BIGINT, converted BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT coalesce(c.lead_source, 'unknown') AS source,
         c.lead_link_id AS link_id,
         l.label AS link_label,
         CASE WHEN c.lead_source = 'whatsapp_ad'
              THEN coalesce(nullif(c.referral_source ->> 'headline', ''), nullif(c.referral_source ->> 'source_id', ''), 'Unnamed ad')
         END AS ad_headline,
         count(*) AS leads,
         count(*) FILTER (WHERE lower(d.label) = 'converted') AS converted
    FROM contacts c
    LEFT JOIN wa_links l ON l.id = c.lead_link_id
    LEFT JOIN lead_dispositions d ON d.id = c.disposition_id
   WHERE c.created_at >= p_since
   GROUP BY 1, 2, 3, 4
   ORDER BY leads DESC
   LIMIT 200
$$;
REVOKE ALL ON FUNCTION public.lead_source_report(TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lead_source_report(TIMESTAMPTZ) TO authenticated;

-- ------------------------------------------------------------
-- Contacts filter with tags: adds lead source and company
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ);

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
  p_day_end TIMESTAMPTZ DEFAULT NULL,
  p_lead_source TEXT DEFAULT NULL,
  p_company_id UUID DEFAULT NULL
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
      AND (p_lead_source IS NULL OR c.lead_source = p_lead_source)
      AND (p_company_id IS NULL OR c.company_id = p_company_id)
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

ALTER FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID) TO authenticated;

-- ------------------------------------------------------------
-- Invitations: a workspace with companies counts as having data
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    -- Billing records: a workspace that has paid, been noted by the
    -- Metawox team, or ever moved wallet money is never deleted here.
    UNION ALL SELECT 1 FROM payments WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM admin_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM wallet_ledger WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM wa_links WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM companies WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
