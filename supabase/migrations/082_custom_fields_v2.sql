-- Custom fields for every business (roadmap #50).
--
-- Extends the existing custom_fields catalogue so each workspace can
-- shape its own records:
--   * entity: fields on leads (contacts), deals or companies
--   * typed fields: text, long text, number, amount, date, date & time,
--     dropdown, multi-select, yes/no, email, phone, link
--   * help text, default value, section, order, required (checked when
--     a teammate adds or edits a record by hand; WhatsApp leads are
--     never blocked)
--   * visible_to: the lowest role that can see (and so edit) the field;
--     values of hidden fields are kept from lower roles by RLS
--   * show_in_list / show_in_inbox for where a lead field appears
-- Values of deal and company fields live in deal_custom_values and
-- company_custom_values, alongside contact_custom_values.

ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS entity TEXT NOT NULL DEFAULT 'contact';
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS help_text TEXT;
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS default_value TEXT;
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS is_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS section TEXT;
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS visible_to TEXT NOT NULL DEFAULT 'viewer';
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS show_in_list BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE custom_fields ADD COLUMN IF NOT EXISTS show_in_inbox BOOLEAN NOT NULL DEFAULT TRUE;

-- Anything that isn't a known type becomes short text.
UPDATE custom_fields SET field_type = 'text'
 WHERE field_type IS NULL OR field_type NOT IN
   ('text','textarea','number','currency','date','datetime','select','multiselect','boolean','email','phone','url');

-- Keep today's alphabetical order as the starting order.
UPDATE custom_fields f SET position = o.rn
  FROM (SELECT id, row_number() OVER (PARTITION BY account_id ORDER BY lower(field_name)) AS rn FROM custom_fields) o
 WHERE o.id = f.id AND f.position = 0;

ALTER TABLE custom_fields DROP CONSTRAINT IF EXISTS custom_fields_entity_check;
ALTER TABLE custom_fields ADD CONSTRAINT custom_fields_entity_check CHECK (entity IN ('contact','deal','company'));
ALTER TABLE custom_fields DROP CONSTRAINT IF EXISTS custom_fields_type_check;
ALTER TABLE custom_fields ADD CONSTRAINT custom_fields_type_check CHECK (field_type IN
  ('text','textarea','number','currency','date','datetime','select','multiselect','boolean','email','phone','url'));
ALTER TABLE custom_fields DROP CONSTRAINT IF EXISTS custom_fields_visible_check;
ALTER TABLE custom_fields ADD CONSTRAINT custom_fields_visible_check CHECK (visible_to IN ('viewer','agent','admin'));
ALTER TABLE custom_fields DROP CONSTRAINT IF EXISTS custom_fields_lengths_check;
ALTER TABLE custom_fields ADD CONSTRAINT custom_fields_lengths_check CHECK (
  char_length(field_name) BETWEEN 1 AND 60
  AND (help_text IS NULL OR char_length(help_text) <= 200)
  AND (default_value IS NULL OR char_length(default_value) <= 500)
  AND (section IS NULL OR char_length(section) <= 40)
  AND (field_options IS NULL OR pg_column_size(field_options) <= 16000)
) NOT VALID;

CREATE INDEX IF NOT EXISTS idx_custom_fields_account_entity ON custom_fields(account_id, entity, position);

-- Can the signed-in user see this field? (Owners and admins see all.)
CREATE OR REPLACE FUNCTION custom_field_visible(p_field_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM custom_fields f
     WHERE f.id = p_field_id AND is_account_member(f.account_id, f.visible_to::account_role_enum)
  )
$$;
REVOKE ALL ON FUNCTION custom_field_visible(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION custom_field_visible(UUID) TO authenticated;

-- Lead values: hidden fields stay hidden, for reading and writing.
DROP POLICY IF EXISTS contact_custom_values_select ON contact_custom_values;
DROP POLICY IF EXISTS contact_custom_values_modify ON contact_custom_values;
DROP POLICY IF EXISTS contact_custom_values_insert ON contact_custom_values;
DROP POLICY IF EXISTS contact_custom_values_update ON contact_custom_values;
DROP POLICY IF EXISTS contact_custom_values_delete ON contact_custom_values;
CREATE POLICY contact_custom_values_select ON contact_custom_values FOR SELECT USING (
  EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_custom_values.contact_id AND is_account_member(c.account_id))
  AND custom_field_visible(custom_field_id)
);
CREATE POLICY contact_custom_values_insert ON contact_custom_values FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_custom_values.contact_id AND is_account_member(c.account_id, 'agent'))
  AND custom_field_visible(custom_field_id)
);
CREATE POLICY contact_custom_values_update ON contact_custom_values FOR UPDATE USING (
  EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_custom_values.contact_id AND is_account_member(c.account_id, 'agent'))
  AND custom_field_visible(custom_field_id)
);
CREATE POLICY contact_custom_values_delete ON contact_custom_values FOR DELETE USING (
  EXISTS (SELECT 1 FROM contacts c WHERE c.id = contact_custom_values.contact_id AND is_account_member(c.account_id, 'agent'))
  AND custom_field_visible(custom_field_id)
);

-- Deal and company values
CREATE TABLE IF NOT EXISTS deal_custom_values (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         UUID NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  custom_field_id UUID NOT NULL REFERENCES custom_fields(id) ON DELETE CASCADE,
  value           TEXT CHECK (value IS NULL OR char_length(value) <= 5000),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (deal_id, custom_field_id)
);
CREATE TABLE IF NOT EXISTS company_custom_values (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  custom_field_id UUID NOT NULL REFERENCES custom_fields(id) ON DELETE CASCADE,
  value           TEXT CHECK (value IS NULL OR char_length(value) <= 5000),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, custom_field_id)
);
CREATE INDEX IF NOT EXISTS idx_deal_custom_values_field ON deal_custom_values(custom_field_id);
CREATE INDEX IF NOT EXISTS idx_company_custom_values_field ON company_custom_values(custom_field_id);

ALTER TABLE deal_custom_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_custom_values ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deal_custom_values_select ON deal_custom_values;
DROP POLICY IF EXISTS deal_custom_values_insert ON deal_custom_values;
DROP POLICY IF EXISTS deal_custom_values_update ON deal_custom_values;
DROP POLICY IF EXISTS deal_custom_values_delete ON deal_custom_values;
CREATE POLICY deal_custom_values_select ON deal_custom_values FOR SELECT USING (
  EXISTS (SELECT 1 FROM deals d WHERE d.id = deal_custom_values.deal_id AND is_account_member(d.account_id))
  AND custom_field_visible(custom_field_id));
CREATE POLICY deal_custom_values_insert ON deal_custom_values FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM deals d WHERE d.id = deal_custom_values.deal_id AND is_account_member(d.account_id, 'agent'))
  AND custom_field_visible(custom_field_id));
CREATE POLICY deal_custom_values_update ON deal_custom_values FOR UPDATE USING (
  EXISTS (SELECT 1 FROM deals d WHERE d.id = deal_custom_values.deal_id AND is_account_member(d.account_id, 'agent'))
  AND custom_field_visible(custom_field_id));
CREATE POLICY deal_custom_values_delete ON deal_custom_values FOR DELETE USING (
  EXISTS (SELECT 1 FROM deals d WHERE d.id = deal_custom_values.deal_id AND is_account_member(d.account_id, 'agent'))
  AND custom_field_visible(custom_field_id));

DROP POLICY IF EXISTS company_custom_values_select ON company_custom_values;
DROP POLICY IF EXISTS company_custom_values_insert ON company_custom_values;
DROP POLICY IF EXISTS company_custom_values_update ON company_custom_values;
DROP POLICY IF EXISTS company_custom_values_delete ON company_custom_values;
CREATE POLICY company_custom_values_select ON company_custom_values FOR SELECT USING (
  EXISTS (SELECT 1 FROM companies co WHERE co.id = company_custom_values.company_id AND is_account_member(co.account_id))
  AND custom_field_visible(custom_field_id));
CREATE POLICY company_custom_values_insert ON company_custom_values FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM companies co WHERE co.id = company_custom_values.company_id AND is_account_member(co.account_id, 'agent'))
  AND custom_field_visible(custom_field_id));
CREATE POLICY company_custom_values_update ON company_custom_values FOR UPDATE USING (
  EXISTS (SELECT 1 FROM companies co WHERE co.id = company_custom_values.company_id AND is_account_member(co.account_id, 'agent'))
  AND custom_field_visible(custom_field_id));
CREATE POLICY company_custom_values_delete ON company_custom_values FOR DELETE USING (
  EXISTS (SELECT 1 FROM companies co WHERE co.id = company_custom_values.company_id AND is_account_member(co.account_id, 'agent'))
  AND custom_field_visible(custom_field_id));

-- A value must belong to a field of the same workspace and the right kind of record.
CREATE OR REPLACE FUNCTION custom_values_check_field() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_entity TEXT;
  v_field_account UUID;
  v_record_account UUID;
BEGIN
  SELECT entity, account_id INTO v_entity, v_field_account FROM custom_fields WHERE id = NEW.custom_field_id;
  IF TG_TABLE_NAME = 'contact_custom_values' THEN
    SELECT account_id INTO v_record_account FROM contacts WHERE id = NEW.contact_id;
    IF v_entity <> 'contact' THEN RAISE EXCEPTION 'That field is not a lead field' USING ERRCODE = '22023'; END IF;
  ELSIF TG_TABLE_NAME = 'deal_custom_values' THEN
    SELECT account_id INTO v_record_account FROM deals WHERE id = NEW.deal_id;
    IF v_entity <> 'deal' THEN RAISE EXCEPTION 'That field is not a deal field' USING ERRCODE = '22023'; END IF;
  ELSE
    SELECT account_id INTO v_record_account FROM companies WHERE id = NEW.company_id;
    IF v_entity <> 'company' THEN RAISE EXCEPTION 'That field is not a company field' USING ERRCODE = '22023'; END IF;
  END IF;
  IF v_field_account IS DISTINCT FROM v_record_account THEN
    RAISE EXCEPTION 'Field belongs to another workspace' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME <> 'contact_custom_values' THEN
    NEW.updated_at := NOW();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_contact_custom_values_check ON contact_custom_values;
CREATE TRIGGER trg_contact_custom_values_check BEFORE INSERT OR UPDATE OF custom_field_id, contact_id ON contact_custom_values
  FOR EACH ROW EXECUTE FUNCTION custom_values_check_field();
DROP TRIGGER IF EXISTS trg_deal_custom_values_check ON deal_custom_values;
CREATE TRIGGER trg_deal_custom_values_check BEFORE INSERT OR UPDATE ON deal_custom_values
  FOR EACH ROW EXECUTE FUNCTION custom_values_check_field();
DROP TRIGGER IF EXISTS trg_company_custom_values_check ON company_custom_values;
CREATE TRIGGER trg_company_custom_values_check BEFORE INSERT OR UPDATE ON company_custom_values
  FOR EACH ROW EXECUTE FUNCTION custom_values_check_field();
