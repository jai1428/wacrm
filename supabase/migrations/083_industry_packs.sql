-- Industry starter packs (roadmap #51).
--
-- A business picks its industry at signup and its new workspace starts
-- with ready-made lead, deal and company fields, lead outcomes and a
-- sales pipeline, all editable. Existing workspaces can apply a pack
-- from Settings (apply_industry_pack). Applying never removes or
-- renames anything: fields, outcomes and pipelines that already exist
-- (same name) are skipped.
--
-- Rows a pack creates are marked from_starter_pack, so a brand-new
-- workspace that holds only pack setup still counts as empty when its
-- owner accepts an invitation to another workspace.

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS industry TEXT CHECK (industry IS NULL OR char_length(industry) <= 40);
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS from_starter_pack BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pipelines ADD COLUMN IF NOT EXISTS from_starter_pack BOOLEAN NOT NULL DEFAULT FALSE;

-- ------------------------------------------------------------
-- The packs. Field: name, type, choices, section, required, list
-- (column on Contacts), visible (lowest role that sees it).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.industry_pack_catalog()
RETURNS JSONB
LANGUAGE sql IMMUTABLE AS $$
SELECT $json$
{
  "real_estate": {
    "label": "Real estate",
    "lead_fields": [
      {"name": "Budget", "type": "currency", "section": "Requirement", "list": true},
      {"name": "Property type", "type": "select", "choices": ["1 BHK", "2 BHK", "3 BHK", "4+ BHK", "Villa", "Plot", "Commercial"], "section": "Requirement", "list": true},
      {"name": "Preferred location", "type": "text", "section": "Requirement"},
      {"name": "Purpose", "type": "select", "choices": ["Self use", "Investment"], "section": "Requirement"},
      {"name": "Possession timeline", "type": "select", "choices": ["Ready to move", "Within 6 months", "6 to 12 months", "1 to 2 years"], "section": "Requirement"},
      {"name": "Site visit", "type": "datetime", "section": "Site visit"},
      {"name": "Home loan needed", "type": "boolean", "section": "Site visit"}
    ],
    "deal_fields": [
      {"name": "Project", "type": "text"},
      {"name": "Unit number", "type": "text"},
      {"name": "Booking amount", "type": "currency"}
    ],
    "company_fields": [],
    "dispositions": [
      {"label": "Site visit scheduled", "color": "purple"},
      {"label": "Site visit done", "color": "blue"},
      {"label": "Negotiation", "color": "amber"},
      {"label": "Booked", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Property sales", "stages": ["New enquiry", "Site visit scheduled", "Site visit done", "Negotiation", "Booking"]}
  },
  "education": {
    "label": "Education and coaching",
    "lead_fields": [
      {"name": "Course interested", "type": "text", "section": "Course", "list": true},
      {"name": "Qualification", "type": "select", "choices": ["Class 10", "Class 12", "Graduate", "Postgraduate", "Working professional"], "section": "Course"},
      {"name": "Preferred batch", "type": "select", "choices": ["Morning", "Afternoon", "Evening", "Weekend", "Online"], "section": "Course"},
      {"name": "Demo class", "type": "datetime", "section": "Course", "list": true},
      {"name": "Student age", "type": "number", "section": "Student"},
      {"name": "Parent's name", "type": "text", "section": "Student"},
      {"name": "City", "type": "text", "section": "Student"}
    ],
    "deal_fields": [
      {"name": "Course fee", "type": "currency"},
      {"name": "Batch start date", "type": "date"}
    ],
    "company_fields": [],
    "dispositions": [
      {"label": "Demo booked", "color": "purple"},
      {"label": "Demo attended", "color": "blue"},
      {"label": "Fees discussed", "color": "amber"},
      {"label": "Enrolled", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Admissions", "stages": ["Enquiry", "Counselling", "Demo class", "Fees discussion", "Enrolled"]}
  },
  "healthcare": {
    "label": "Clinics and healthcare",
    "lead_fields": [
      {"name": "Treatment or concern", "type": "text", "section": "Visit", "list": true},
      {"name": "Preferred doctor", "type": "text", "section": "Visit"},
      {"name": "Appointment", "type": "datetime", "section": "Visit", "list": true},
      {"name": "First visit", "type": "boolean", "section": "Visit"},
      {"name": "Age", "type": "number", "section": "Patient"},
      {"name": "Gender", "type": "select", "choices": ["Female", "Male", "Other"], "section": "Patient"},
      {"name": "Has health insurance", "type": "boolean", "section": "Patient"}
    ],
    "deal_fields": [
      {"name": "Treatment cost", "type": "currency"}
    ],
    "company_fields": [],
    "dispositions": [
      {"label": "Appointment booked", "color": "purple"},
      {"label": "Visited", "color": "blue"},
      {"label": "Follow-up visit due", "color": "amber"},
      {"label": "Treatment started", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Patient journey", "stages": ["Enquiry", "Appointment booked", "Consulted", "Treatment plan", "Treatment started"]}
  },
  "finance": {
    "label": "Loans and insurance",
    "lead_fields": [
      {"name": "Product", "type": "select", "choices": ["Home loan", "Personal loan", "Business loan", "Car loan", "Life insurance", "Health insurance", "Motor insurance"], "section": "Requirement", "list": true},
      {"name": "Amount needed", "type": "currency", "section": "Requirement", "list": true},
      {"name": "Employment type", "type": "select", "choices": ["Salaried", "Self-employed", "Business owner"], "section": "Profile"},
      {"name": "Monthly income", "type": "currency", "section": "Profile", "visible": "agent"},
      {"name": "City", "type": "text", "section": "Profile"},
      {"name": "Documents received", "type": "boolean", "section": "Documents"},
      {"name": "Renewal date", "type": "date", "section": "Documents"}
    ],
    "deal_fields": [
      {"name": "Lender or insurer", "type": "text"},
      {"name": "Sanctioned amount", "type": "currency"},
      {"name": "Loan or policy number", "type": "text"}
    ],
    "company_fields": [
      {"name": "GST number", "type": "text"}
    ],
    "dispositions": [
      {"label": "Documents pending", "color": "purple"},
      {"label": "Under review", "color": "blue"},
      {"label": "Approved", "color": "amber"},
      {"label": "Disbursed or issued", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Applications", "stages": ["Lead", "Documents collected", "Submitted to lender", "Approved", "Disbursed or issued"]}
  },
  "travel": {
    "label": "Travel and tours",
    "lead_fields": [
      {"name": "Destination", "type": "text", "section": "Trip", "list": true},
      {"name": "Departure date", "type": "date", "section": "Trip", "list": true},
      {"name": "Return date", "type": "date", "section": "Trip"},
      {"name": "Travellers", "type": "number", "section": "Trip"},
      {"name": "Trip type", "type": "select", "choices": ["Honeymoon", "Family", "Friends", "Solo", "Corporate", "Pilgrimage"], "section": "Trip"},
      {"name": "Budget per person", "type": "currency", "section": "Trip"},
      {"name": "Passport ready", "type": "boolean", "section": "Documents"}
    ],
    "deal_fields": [
      {"name": "Package cost", "type": "currency"},
      {"name": "Advance paid", "type": "currency"}
    ],
    "company_fields": [],
    "dispositions": [
      {"label": "Itinerary sent", "color": "purple"},
      {"label": "Quote sent", "color": "blue"},
      {"label": "Advance paid", "color": "amber"},
      {"label": "Trip booked", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Trip bookings", "stages": ["Enquiry", "Itinerary shared", "Quote sent", "Advance paid", "Trip confirmed"]}
  },
  "ecommerce": {
    "label": "E-commerce and retail",
    "lead_fields": [
      {"name": "Interested product", "type": "text", "section": "Order", "list": true},
      {"name": "Order ID", "type": "text", "section": "Order"},
      {"name": "Order value", "type": "currency", "section": "Order", "list": true},
      {"name": "Cash on delivery confirmed", "type": "boolean", "section": "Order"},
      {"name": "Delivery pincode", "type": "text", "section": "Customer"},
      {"name": "Customer type", "type": "select", "choices": ["New", "Repeat", "Wholesale"], "section": "Customer"}
    ],
    "deal_fields": [
      {"name": "Order ID", "type": "text"},
      {"name": "Payment mode", "type": "select", "choices": ["UPI", "Card", "Cash on delivery", "Bank transfer"]}
    ],
    "company_fields": [
      {"name": "GST number", "type": "text"}
    ],
    "dispositions": [
      {"label": "Payment pending", "color": "amber"},
      {"label": "Cart abandoned", "color": "purple"},
      {"label": "Return requested", "color": "blue"},
      {"label": "Order placed", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Orders", "stages": ["New lead", "Product shared", "Payment pending", "Order placed", "Delivered"]}
  },
  "automobile": {
    "label": "Automobile dealers",
    "lead_fields": [
      {"name": "Model interested", "type": "text", "section": "Vehicle", "list": true},
      {"name": "Fuel type", "type": "select", "choices": ["Petrol", "Diesel", "CNG", "Electric", "Hybrid"], "section": "Vehicle"},
      {"name": "Budget", "type": "currency", "section": "Vehicle"},
      {"name": "Test drive", "type": "datetime", "section": "Vehicle", "list": true},
      {"name": "Purchase timeline", "type": "select", "choices": ["This week", "This month", "1 to 3 months", "Later"], "section": "Buying"},
      {"name": "Exchange vehicle", "type": "boolean", "section": "Buying"},
      {"name": "Finance needed", "type": "boolean", "section": "Buying"}
    ],
    "deal_fields": [
      {"name": "Booking amount", "type": "currency"},
      {"name": "Delivery date", "type": "date"}
    ],
    "company_fields": [],
    "dispositions": [
      {"label": "Test drive booked", "color": "purple"},
      {"label": "Test drive done", "color": "blue"},
      {"label": "Quotation sent", "color": "amber"},
      {"label": "Booked", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Vehicle sales", "stages": ["Enquiry", "Test drive", "Quotation", "Booking", "Delivered"]}
  },
  "agency": {
    "label": "Agencies and services",
    "lead_fields": [
      {"name": "Service needed", "type": "text", "section": "Requirement", "list": true},
      {"name": "Budget", "type": "currency", "section": "Requirement", "list": true},
      {"name": "Decision timeline", "type": "select", "choices": ["Immediately", "This month", "1 to 3 months", "Just exploring"], "section": "Requirement"},
      {"name": "Business type", "type": "text", "section": "Business"},
      {"name": "Website", "type": "url", "section": "Business"}
    ],
    "deal_fields": [
      {"name": "Contract value", "type": "currency"},
      {"name": "Start date", "type": "date"}
    ],
    "company_fields": [
      {"name": "GST number", "type": "text"}
    ],
    "dispositions": [
      {"label": "Meeting scheduled", "color": "purple"},
      {"label": "Proposal sent", "color": "blue"},
      {"label": "Negotiation", "color": "amber"},
      {"label": "Signed", "color": "emerald", "closed": true}
    ],
    "pipeline": {"name": "Client deals", "stages": ["Lead", "Discovery call", "Proposal sent", "Negotiation", "Signed"]}
  },
  "other": {
    "label": "Other",
    "lead_fields": [],
    "deal_fields": [],
    "company_fields": [],
    "dispositions": [],
    "pipeline": null
  }
}
$json$::jsonb
$$;
GRANT EXECUTE ON FUNCTION public.industry_pack_catalog() TO authenticated, anon;

-- ------------------------------------------------------------
-- Applies a pack to a workspace. Internal: callers check access.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION apply_industry_pack_to(p_account_id UUID, p_industry TEXT, p_actor UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pack     JSONB := public.industry_pack_catalog() -> p_industry;
  v_entity   TEXT;
  v_key      TEXT;
  v_f        JSONB;
  v_d        JSONB;
  v_pos      INTEGER;
  v_fields   INTEGER := 0;
  v_outcomes INTEGER := 0;
  v_pipeline UUID;
  v_stage    TEXT;
  v_i        INTEGER;
  v_colors   TEXT[] := ARRAY['#3b82f6', '#8b5cf6', '#f59e0b', '#f97316', '#10b981', '#06b6d4', '#ec4899'];
  v_pipe_new BOOLEAN := FALSE;
BEGIN
  IF v_pack IS NULL THEN
    RAISE EXCEPTION 'Unknown industry' USING ERRCODE = '22023';
  END IF;

  UPDATE accounts SET industry = p_industry WHERE id = p_account_id;

  -- Fields
  FOREACH v_entity IN ARRAY ARRAY['contact', 'deal', 'company'] LOOP
    v_key := CASE v_entity WHEN 'contact' THEN 'lead_fields' WHEN 'deal' THEN 'deal_fields' ELSE 'company_fields' END;
    SELECT coalesce(max(position), 0) INTO v_pos FROM custom_fields WHERE account_id = p_account_id AND entity = v_entity;
    FOR v_f IN SELECT * FROM jsonb_array_elements(coalesce(v_pack -> v_key, '[]'::jsonb)) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM custom_fields
         WHERE account_id = p_account_id AND entity = v_entity AND lower(field_name) = lower(v_f ->> 'name')
      ) THEN
        v_pos := v_pos + 1;
        INSERT INTO custom_fields(account_id, user_id, field_name, field_type, field_options, entity, section,
                                  is_required, show_in_list, show_in_inbox, visible_to, position, from_starter_pack)
        VALUES (p_account_id, p_actor, v_f ->> 'name', v_f ->> 'type',
                CASE WHEN v_f ? 'choices' THEN jsonb_build_object('choices', v_f -> 'choices') END,
                v_entity, v_f ->> 'section', coalesce((v_f ->> 'required')::boolean, false),
                v_entity = 'contact' AND coalesce((v_f ->> 'list')::boolean, false),
                v_entity = 'contact', coalesce(v_f ->> 'visible', 'viewer'), v_pos, true);
        v_fields := v_fields + 1;
      END IF;
    END LOOP;
  END LOOP;

  -- Lead outcomes: new open ones go after the existing open ones, closed ones at the end.
  FOR v_d IN SELECT * FROM jsonb_array_elements(coalesce(v_pack -> 'dispositions', '[]'::jsonb)) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM lead_dispositions WHERE account_id = p_account_id AND lower(label) = lower(v_d ->> 'label')
    ) THEN
      INSERT INTO lead_dispositions(account_id, label, color, position, is_closed)
      VALUES (p_account_id, v_d ->> 'label', coalesce(v_d ->> 'color', 'blue'),
              1000 + v_outcomes, coalesce((v_d ->> 'closed')::boolean, false));
      v_outcomes := v_outcomes + 1;
    END IF;
  END LOOP;
  IF v_outcomes > 0 THEN
    UPDATE lead_dispositions d SET position = o.rn
      FROM (SELECT id, row_number() OVER (ORDER BY is_closed, position, label) AS rn
              FROM lead_dispositions WHERE account_id = p_account_id) o
     WHERE d.id = o.id;
  END IF;

  -- Pipeline
  IF v_pack -> 'pipeline' IS NOT NULL AND jsonb_typeof(v_pack -> 'pipeline') = 'object'
     AND NOT EXISTS (SELECT 1 FROM pipelines WHERE account_id = p_account_id AND lower(name) = lower(v_pack -> 'pipeline' ->> 'name')) THEN
    INSERT INTO pipelines(account_id, user_id, name, from_starter_pack)
    VALUES (p_account_id, p_actor, v_pack -> 'pipeline' ->> 'name', true)
    RETURNING id INTO v_pipeline;
    v_i := 0;
    FOR v_stage IN SELECT jsonb_array_elements_text(v_pack -> 'pipeline' -> 'stages') LOOP
      INSERT INTO pipeline_stages(pipeline_id, name, position, color)
      VALUES (v_pipeline, v_stage, v_i, v_colors[(v_i % array_length(v_colors, 1)) + 1]);
      v_i := v_i + 1;
    END LOOP;
    v_pipe_new := TRUE;
  END IF;

  RETURN jsonb_build_object('industry', p_industry, 'fields_added', v_fields,
                            'outcomes_added', v_outcomes, 'pipeline_added', v_pipe_new,
                            'pipeline_name', v_pack -> 'pipeline' ->> 'name');
END;
$$;
REVOKE ALL ON FUNCTION apply_industry_pack_to(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- Settings: an owner or admin applies a pack to their own workspace.
CREATE OR REPLACE FUNCTION public.apply_industry_pack(p_industry TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_account UUID;
BEGIN
  SELECT account_id INTO v_account FROM profiles WHERE user_id = auth.uid();
  IF v_account IS NULL OR NOT is_account_member(v_account, 'admin') THEN
    RAISE EXCEPTION 'Only owners and admins can apply a starter pack' USING ERRCODE = '42501';
  END IF;
  RETURN apply_industry_pack_to(v_account, p_industry, auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.apply_industry_pack(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_industry_pack(TEXT) TO authenticated;

-- Signup: the industry picked on the signup form (user metadata) is
-- applied when the new workspace is created. Only for brand-new users,
-- so a workspace created later (leaving a team) starts plain. A failure
-- here never blocks signing up.
CREATE OR REPLACE FUNCTION accounts_apply_signup_pack() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_industry TEXT;
  v_created  TIMESTAMPTZ;
BEGIN
  SELECT raw_user_meta_data ->> 'industry', created_at INTO v_industry, v_created
    FROM auth.users WHERE id = NEW.owner_user_id;
  IF v_industry IS NULL OR v_created < NOW() - INTERVAL '10 minutes'
     OR public.industry_pack_catalog() -> v_industry IS NULL THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM apply_industry_pack_to(NEW.id, v_industry, NEW.owner_user_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Starter pack % not applied to account %: %', v_industry, NEW.id, SQLERRM;
  END;
  RETURN NEW;
END;
$$;
-- Named to run after trg_accounts_seed_dispositions (triggers fire in name order).
DROP TRIGGER IF EXISTS trg_accounts_z_signup_pack ON accounts;
CREATE TRIGGER trg_accounts_z_signup_pack
  AFTER INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION accounts_apply_signup_pack();

-- ------------------------------------------------------------
-- Invitations: setup made by a starter pack doesn't count as data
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
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id AND NOT from_starter_pack
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id AND NOT from_starter_pack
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
