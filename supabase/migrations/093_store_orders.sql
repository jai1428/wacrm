-- 093: Shopify and WooCommerce on WhatsApp (roadmap #26)
--
-- A store posts order and checkout events to an incoming webhook.
-- Orders are kept with the events already messaged, so each WhatsApp
-- template goes out once per order. Abandoned checkouts are kept as
-- carts; the scheduler sends one recovery message after the wait, and a
-- cart is marked recovered when its order arrives.

CREATE TABLE IF NOT EXISTS store_orders (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  hook_id       UUID REFERENCES inbound_hooks(id) ON DELETE SET NULL,
  contact_id    UUID REFERENCES contacts(id) ON DELETE SET NULL,
  platform      TEXT NOT NULL CHECK (platform IN ('shopify', 'woocommerce')),
  external_id   TEXT NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 100),
  order_number  TEXT CHECK (order_number IS NULL OR char_length(order_number) <= 60),
  status        TEXT NOT NULL DEFAULT 'placed' CHECK (char_length(status) <= 40),
  total         TEXT CHECK (total IS NULL OR char_length(total) <= 40),
  items         TEXT CHECK (items IS NULL OR char_length(items) <= 300),
  events_sent   TEXT[] NOT NULL DEFAULT '{}',
  cart_id       UUID,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, platform, external_id)
);
CREATE INDEX IF NOT EXISTS idx_store_orders_hook ON store_orders(hook_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_store_orders_number ON store_orders(account_id, order_number) WHERE order_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_store_orders_contact ON store_orders(contact_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS store_carts (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id         UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  hook_id            UUID REFERENCES inbound_hooks(id) ON DELETE SET NULL,
  contact_id         UUID REFERENCES contacts(id) ON DELETE SET NULL,
  platform           TEXT NOT NULL CHECK (platform IN ('shopify', 'woocommerce')),
  checkout_ref       TEXT NOT NULL CHECK (char_length(checkout_ref) BETWEEN 1 AND 100),
  total              TEXT CHECK (total IS NULL OR char_length(total) <= 40),
  items              TEXT CHECK (items IS NULL OR char_length(items) <= 300),
  cart_link          TEXT CHECK (cart_link IS NULL OR char_length(cart_link) <= 1000),
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sent', 'recovered', 'skipped', 'failed')),
  send_at            TIMESTAMPTZ,
  template_name      TEXT,
  template_language  TEXT,
  params             JSONB NOT NULL DEFAULT '[]',
  sent_at            TIMESTAMPTZ,
  recovered_at       TIMESTAMPTZ,
  order_id           UUID REFERENCES store_orders(id) ON DELETE SET NULL,
  last_error         TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, checkout_ref)
);
CREATE INDEX IF NOT EXISTS idx_store_carts_due ON store_carts(send_at) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_store_carts_hook ON store_carts(hook_id, created_at DESC);

ALTER TABLE store_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS store_orders_select ON store_orders;
CREATE POLICY store_orders_select ON store_orders FOR SELECT USING (is_account_member(account_id));

ALTER TABLE store_carts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS store_carts_select ON store_carts;
CREATE POLICY store_carts_select ON store_carts FOR SELECT USING (is_account_member(account_id));
-- Both are written by the server only.

-- Abandoned-cart messages that are due, every 10 minutes.
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-store-carts-cron';
SELECT cron.schedule(
  'metawox-store-carts-cron',
  '*/10 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/store/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
