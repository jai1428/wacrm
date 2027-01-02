-- ============================================================
-- 133: Quotations (roadmap #82)
--
-- A teammate builds a quotation for a contact from the product catalog
-- (or free lines), with discounts, GST / tax, validity and terms, and
-- sends it on WhatsApp as a PDF with a link. The customer opens the
-- link and accepts or declines; an accepted quotation marks its deal
-- won with the quotation's value. Sent quotations that get no answer
-- remind the teammate, and expire after their validity date.
--
--   * quote_settings   — business details on the quotation, numbering, defaults
--   * quotations       — each quotation (and each revision of one)
--   * quotation_next_number() — Q-2027-0001 style numbers per workspace
--   * quote_reminders()        — hourly: reminders and expiry
--   * notifications    — new type 'quote'
-- ============================================================

CREATE TABLE IF NOT EXISTS public.quote_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  prefix TEXT NOT NULL DEFAULT 'Q' CHECK (prefix ~ '^[A-Za-z0-9/-]{1,10}$'),
  next_number INTEGER NOT NULL DEFAULT 1 CHECK (next_number >= 1),
  number_year INTEGER,
  validity_days INTEGER NOT NULL DEFAULT 15 CHECK (validity_days BETWEEN 1 AND 365),
  reminder_days INTEGER NOT NULL DEFAULT 3 CHECK (reminder_days BETWEEN 0 AND 60),
  tax_mode TEXT NOT NULL DEFAULT 'single' CHECK (tax_mode IN ('single', 'cgst_sgst', 'igst', 'none')),
  terms TEXT CHECK (terms IS NULL OR char_length(terms) <= 4000),
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000),
  business_name TEXT CHECK (business_name IS NULL OR char_length(business_name) <= 200),
  business_address TEXT CHECK (business_address IS NULL OR char_length(business_address) <= 600),
  business_tax_id TEXT CHECK (business_tax_id IS NULL OR char_length(business_tax_id) <= 40),
  business_phone TEXT CHECK (business_phone IS NULL OR char_length(business_phone) <= 40),
  business_email TEXT CHECK (business_email IS NULL OR char_length(business_email) <= 200),
  logo_url TEXT CHECK (logo_url IS NULL OR char_length(logo_url) <= 1000),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.quote_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS quote_settings_select ON public.quote_settings;
CREATE POLICY quote_settings_select ON public.quote_settings FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS quote_settings_write ON public.quote_settings;
CREATE POLICY quote_settings_write ON public.quote_settings FOR ALL
  USING (is_account_member(account_id, 'admin')) WITH CHECK (is_account_member(account_id, 'admin'));

CREATE TABLE IF NOT EXISTS public.quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- Given when the quotation is first sent; revisions keep it with a higher version.
  number TEXT CHECK (number IS NULL OR char_length(number) <= 40),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  parent_id UUID REFERENCES public.quotations(id) ON DELETE SET NULL,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  deal_id UUID REFERENCES deals(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  title TEXT CHECK (title IS NULL OR char_length(title) <= 200),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'declined', 'expired', 'replaced')),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  tax_mode TEXT NOT NULL DEFAULT 'single' CHECK (tax_mode IN ('single', 'cgst_sgst', 'igst', 'none')),
  -- [{ productId, name, description, qty, unit, unitPrice, discountPct, taxRate, taxCode }]
  items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) <= 100),
  extra_discount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (extra_discount >= 0),
  shipping NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (shipping >= 0),
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  valid_until DATE,
  notes TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000),
  terms TEXT CHECK (terms IS NULL OR char_length(terms) <= 4000),
  -- The business details and customer as printed when it was sent.
  snapshot JSONB,
  public_token TEXT UNIQUE CHECK (public_token IS NULL OR char_length(public_token) BETWEEN 20 AND 80),
  sent_at TIMESTAMPTZ,
  sent_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  viewed_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  declined_at TIMESTAMPTZ,
  response_name TEXT CHECK (response_name IS NULL OR char_length(response_name) <= 120),
  response_note TEXT CHECK (response_note IS NULL OR char_length(response_note) <= 1000),
  reminded_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS quotations_number_version ON public.quotations (account_id, number, version) WHERE number IS NOT NULL;
CREATE INDEX IF NOT EXISTS quotations_account_created ON public.quotations (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quotations_contact ON public.quotations (contact_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quotations_deal ON public.quotations (deal_id) WHERE deal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS quotations_waiting ON public.quotations (sent_at) WHERE status = 'sent';

ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS quotations_select ON public.quotations;
CREATE POLICY quotations_select ON public.quotations FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS quotations_insert ON public.quotations;
CREATE POLICY quotations_insert ON public.quotations FOR INSERT WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS quotations_update ON public.quotations;
CREATE POLICY quotations_update ON public.quotations FOR UPDATE
  USING (is_account_member(account_id, 'agent')) WITH CHECK (is_account_member(account_id, 'agent'));
DROP POLICY IF EXISTS quotations_delete ON public.quotations;
-- Owners and admins delete any; agents only their own drafts.
CREATE POLICY quotations_delete ON public.quotations FOR DELETE USING (
  is_account_member(account_id, 'admin')
  OR (is_account_member(account_id, 'agent') AND status = 'draft' AND created_by = auth.uid())
);

-- Only drafts are edited; a sent quotation changes only by being answered,
-- expiring or being replaced by a revision (the server does those).
CREATE OR REPLACE FUNCTION public.quotations_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
    IF NEW.items IS DISTINCT FROM OLD.items OR NEW.total IS DISTINCT FROM OLD.total
       OR NEW.contact_id IS DISTINCT FROM OLD.contact_id OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.number IS DISTINCT FROM OLD.number OR NEW.version IS DISTINCT FROM OLD.version THEN
      RAISE EXCEPTION 'a sent quotation can''t be changed; make a revision' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS quotations_guard ON public.quotations;
CREATE TRIGGER quotations_guard BEFORE INSERT OR UPDATE ON public.quotations
  FOR EACH ROW EXECUTE FUNCTION public.quotations_guard();

-- The next quotation number for a workspace, e.g. Q-2027-0001. The count
-- starts again each calendar year (workspace time zone).
CREATE OR REPLACE FUNCTION public.quotation_next_number(p_account UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz TEXT := coalesce((SELECT time_zone FROM report_settings WHERE account_id = p_account), 'Asia/Kolkata');
  v_year INTEGER := extract(year FROM now() AT TIME ZONE v_tz)::int;
  v_prefix TEXT;
  v_n INTEGER;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_account_member(p_account, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  INSERT INTO quote_settings (account_id) VALUES (p_account) ON CONFLICT (account_id) DO NOTHING;
  UPDATE quote_settings
     SET next_number = CASE WHEN number_year IS DISTINCT FROM v_year THEN 2 ELSE next_number + 1 END,
         number_year = v_year
   WHERE account_id = p_account
  RETURNING prefix, next_number - 1 INTO v_prefix, v_n;
  RETURN v_prefix || '-' || v_year || '-' || lpad(v_n::text, 4, '0');
END;
$$;
ALTER FUNCTION public.quotation_next_number(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.quotation_next_number(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quotation_next_number(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------
-- Notifications
-- ------------------------------------------------------------
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'wallet_low', 'mention', 'follow_up_due', 'partner_request',
                  'broadcast_paused', 'ai_limit', 'report_digest', 'lead_assigned', 'ab_test', 'advisor', 'quote'));
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS quotation_id UUID REFERENCES public.quotations(id) ON DELETE CASCADE;

-- Hourly: remind whoever sent a quotation that has had no answer, and
-- mark quotations past their validity date as expired.
CREATE OR REPLACE FUNCTION public.quote_reminders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  UPDATE quotations q
     SET status = 'expired'
    FROM accounts a
   WHERE q.account_id = a.id
     AND q.status = 'sent'
     AND q.valid_until IS NOT NULL
     AND q.valid_until < (now() AT TIME ZONE coalesce((SELECT time_zone FROM report_settings r WHERE r.account_id = q.account_id), 'Asia/Kolkata'))::date;

  WITH due AS (
    SELECT q.id, q.account_id, coalesce(q.sent_by, q.created_by) AS who, q.number, q.total, q.currency, c.name AS contact_name, c.phone
      FROM quotations q
      JOIN contacts c ON c.id = q.contact_id
      LEFT JOIN quote_settings s ON s.account_id = q.account_id
     WHERE q.status = 'sent'
       AND q.reminded_at IS NULL
       AND coalesce(s.reminder_days, 3) > 0
       AND q.sent_at < now() - make_interval(days => coalesce(s.reminder_days, 3))
     LIMIT 500
  ), marked AS (
    UPDATE quotations q SET reminded_at = now() FROM due WHERE q.id = due.id RETURNING due.*
  )
  INSERT INTO notifications (account_id, user_id, type, title, body, quotation_id)
  SELECT m.account_id, m.who, 'quote',
         'Follow up on quotation ' || coalesce(m.number, ''),
         coalesce(nullif(m.contact_name, ''), m.phone, 'The customer') || ' hasn''t answered yet (' || m.currency || ' ' || to_char(m.total, 'FM999999999990.00') || ').',
         m.id
    FROM marked m
   WHERE m.who IS NOT NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
ALTER FUNCTION public.quote_reminders() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.quote_reminders() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-quote-reminders';
SELECT cron.schedule('metawox-quote-reminders', '17 * * * *', $$ SELECT public.quote_reminders() $$);

-- Check: expect 2, 3, 1
SELECT
  (SELECT count(*) FROM pg_tables WHERE tablename IN ('quote_settings', 'quotations')) AS tables,
  (SELECT count(*) FROM pg_proc WHERE proname IN ('quotation_next_number', 'quote_reminders', 'quotations_guard')) AS functions,
  (SELECT count(*) FROM cron.job WHERE jobname = 'metawox-quote-reminders') AS schedule;
