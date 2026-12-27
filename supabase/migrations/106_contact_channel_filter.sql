-- Contacts can be filtered by channel (WhatsApp number, Instagram,
-- Messenger), and search also matches Instagram handles.
-- filter_contacts_by_tags gains p_channel; everything else is as in 084.

DROP FUNCTION IF EXISTS public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB);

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
  p_company_id UUID DEFAULT NULL,
  p_field_filters JSONB DEFAULT NULL,
  p_channel TEXT DEFAULT NULL         -- 'whatsapp' | 'instagram' | 'messenger'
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

ALTER FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB, TEXT) TO authenticated;

-- Instagram and Messenger senders were saved with a capitalised lead
-- source ('Instagram', 'Messenger'); store them like the other sources.
UPDATE contacts SET lead_source = lower(lead_source) WHERE lead_source IN ('Instagram', 'Messenger');
