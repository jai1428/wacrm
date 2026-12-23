-- Filter contacts by custom lead fields (roadmap #50).
--
-- filter_contacts_by_tags gains p_field_filters, a JSON list of
-- {"field": <custom field id>, "op": <operator>, "value": <text>},
-- and no longer requires tags (an empty tag list means "any tags").
-- It stays SECURITY INVOKER, so a field hidden from the user's role
-- (082) can't be used to find contacts either.

-- Does one stored value match a filter?
CREATE OR REPLACE FUNCTION public.custom_value_matches(p_value TEXT, p_op TEXT, p_arg TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  v TEXT := btrim(coalesce(p_value, ''));
  a TEXT := btrim(coalesce(p_arg, ''));
BEGIN
  IF v = '' THEN
    RETURN FALSE;
  END IF;
  CASE p_op
    WHEN 'is' THEN RETURN lower(v) = lower(a);
    WHEN 'is_not' THEN RETURN lower(v) <> lower(a);
    WHEN 'contains' THEN RETURN position(lower(a) IN lower(v)) > 0;
    WHEN 'not_empty' THEN RETURN TRUE;
    WHEN 'gte', 'lte' THEN
      -- Numbers compare as numbers; dates (YYYY-MM-DD / ISO) as text.
      IF v ~ '^-?[0-9]+(\.[0-9]+)?$' AND a ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
        RETURN CASE WHEN p_op = 'gte' THEN v::numeric >= a::numeric ELSE v::numeric <= a::numeric END;
      END IF;
      IF a ~ '^\d{4}-\d{2}-\d{2}' AND v ~ '^\d{4}-\d{2}-\d{2}' THEN
        RETURN CASE WHEN p_op = 'gte' THEN left(v, 10) >= left(a, 10) ELSE left(v, 10) <= left(a, 10) END;
      END IF;
      RETURN FALSE;
    WHEN 'has' THEN
      IF left(v, 1) = '[' THEN
        BEGIN
          RETURN EXISTS (SELECT 1 FROM jsonb_array_elements_text(v::jsonb) e WHERE lower(e) = lower(a));
        EXCEPTION WHEN others THEN
          RETURN lower(v) = lower(a);
        END;
      END IF;
      RETURN lower(v) = lower(a);
    ELSE
      RETURN FALSE;
  END CASE;
END;
$$;

-- Does a contact pass every field filter?
CREATE OR REPLACE FUNCTION public.contact_matches_field_filters(p_contact_id UUID, p_filters JSONB)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT coalesce(bool_and(
    CASE
      WHEN f ->> 'op' = 'empty' THEN NOT EXISTS (
        SELECT 1 FROM contact_custom_values v
         WHERE v.contact_id = p_contact_id
           AND v.custom_field_id = (f ->> 'field')::uuid
           AND btrim(coalesce(v.value, '')) <> '')
      ELSE EXISTS (
        SELECT 1 FROM contact_custom_values v
         WHERE v.contact_id = p_contact_id
           AND v.custom_field_id = (f ->> 'field')::uuid
           AND custom_value_matches(v.value, f ->> 'op', f ->> 'value'))
    END), TRUE)
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_filters) = 'array' THEN p_filters ELSE '[]'::jsonb END) f
  WHERE (f ->> 'field') ~ '^[0-9a-fA-F-]{36}$'
$$;

DROP FUNCTION IF EXISTS public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID);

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
  p_field_filters JSONB DEFAULT NULL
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

ALTER FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT, TEXT, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, UUID, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.contact_matches_field_filters(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contact_matches_field_filters(UUID, JSONB) TO authenticated;
