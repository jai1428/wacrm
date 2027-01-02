-- ============================================================
-- 132: Product catalog (roadmap #81, part 1)
--
-- One list of products and services per workspace, for B2B and D2C:
-- category, price (fixed, a range, or "on request"), unit, minimum
-- order, tax rate and tax code (GST % and HSN/SAC in India), specs,
-- images, a brochure PDF and optional stock. Teammates send products
-- from the inbox; quotations (#82) build on this list.
--
-- Owners and admins manage the list; everyone in the workspace can see it.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  sku TEXT CHECK (sku IS NULL OR char_length(sku) BETWEEN 1 AND 64),
  category TEXT CHECK (category IS NULL OR char_length(category) BETWEEN 1 AND 80),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 2000),
  price_type TEXT NOT NULL DEFAULT 'fixed' CHECK (price_type IN ('fixed', 'range', 'on_request')),
  price NUMERIC(14, 2) CHECK (price IS NULL OR price >= 0),
  price_max NUMERIC(14, 2) CHECK (price_max IS NULL OR price_max >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  unit TEXT CHECK (unit IS NULL OR char_length(unit) BETWEEN 1 AND 30),
  min_order NUMERIC(14, 3) CHECK (min_order IS NULL OR min_order > 0),
  tax_rate NUMERIC(5, 2) CHECK (tax_rate IS NULL OR (tax_rate >= 0 AND tax_rate <= 100)),
  tax_code TEXT CHECK (tax_code IS NULL OR char_length(tax_code) BETWEEN 1 AND 20),
  -- [{ "label": "Size", "value": "4 x 6 ft" }, ...]
  specs JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(specs) = 'array' AND jsonb_array_length(specs) <= 30),
  images TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(images) <= 8),
  brochure_url TEXT CHECK (brochure_url IS NULL OR char_length(brochure_url) <= 1000),
  brochure_name TEXT CHECK (brochure_name IS NULL OR char_length(brochure_name) <= 120),
  link TEXT CHECK (link IS NULL OR (char_length(link) <= 1000 AND link ~* '^https?://')),
  -- NULL means stock isn't tracked.
  stock INTEGER CHECK (stock IS NULL OR stock >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import', 'shopify', 'woocommerce')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT products_price_shape CHECK (
    (price_type = 'fixed' AND price IS NOT NULL)
    OR (price_type = 'range' AND price IS NOT NULL AND price_max IS NOT NULL AND price_max >= price)
    OR (price_type = 'on_request')
  )
);
-- A code is unique within a workspace (imports update by it).
CREATE UNIQUE INDEX IF NOT EXISTS products_account_sku ON public.products (account_id, lower(sku)) WHERE sku IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_account_active ON public.products (account_id, active, name);
CREATE INDEX IF NOT EXISTS products_account_category ON public.products (account_id, category) WHERE category IS NOT NULL;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS products_select ON public.products;
CREATE POLICY products_select ON public.products FOR SELECT USING (is_account_member(account_id));
DROP POLICY IF EXISTS products_insert ON public.products;
CREATE POLICY products_insert ON public.products FOR INSERT WITH CHECK (is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS products_update ON public.products;
CREATE POLICY products_update ON public.products FOR UPDATE
  USING (is_account_member(account_id, 'admin')) WITH CHECK (is_account_member(account_id, 'admin'));
DROP POLICY IF EXISTS products_delete ON public.products;
CREATE POLICY products_delete ON public.products FOR DELETE USING (is_account_member(account_id, 'admin'));

-- Keeps the text tidy and updated_at right.
CREATE OR REPLACE FUNCTION public.products_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.name := btrim(NEW.name);
  NEW.sku := nullif(btrim(NEW.sku), '');
  NEW.category := nullif(btrim(NEW.category), '');
  NEW.unit := nullif(btrim(NEW.unit), '');
  NEW.tax_code := nullif(btrim(NEW.tax_code), '');
  IF NEW.price_type = 'on_request' THEN
    NEW.price := NULL;
    NEW.price_max := NULL;
  ELSIF NEW.price_type = 'fixed' THEN
    NEW.price_max := NULL;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS products_guard ON public.products;
CREATE TRIGGER products_guard BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.products_guard();

-- Check: expect 1, 4, 1
SELECT
  (SELECT count(*) FROM pg_tables WHERE tablename = 'products') AS products,
  (SELECT count(*) FROM pg_policy WHERE polrelid = 'public.products'::regclass) AS policies,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'products_guard') AS guard;
