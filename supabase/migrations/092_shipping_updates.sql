-- 092: Shipping updates on WhatsApp (roadmap #27)
--
-- Shiprocket, Shipway or any courier tool posts tracking events to an
-- incoming webhook. Each shipment is kept by its AWB, with the stages
-- already messaged, so a WhatsApp template goes out once per stage.
-- Shiprocket's events carry no phone number, so a workspace can save a
-- Shiprocket API user; the server uses it to look up the order's phone.

CREATE TABLE IF NOT EXISTS shipments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  hook_id        UUID REFERENCES inbound_hooks(id) ON DELETE SET NULL,
  contact_id     UUID REFERENCES contacts(id) ON DELETE SET NULL,
  awb            TEXT CHECK (awb IS NULL OR char_length(awb) <= 100),
  order_ref      TEXT CHECK (order_ref IS NULL OR char_length(order_ref) <= 100),
  courier        TEXT CHECK (courier IS NULL OR char_length(courier) <= 100),
  status         TEXT CHECK (status IS NULL OR char_length(status) <= 100),
  eta            TEXT CHECK (eta IS NULL OR char_length(eta) <= 60),
  stages_sent    TEXT[] NOT NULL DEFAULT '{}',
  last_event_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (awb IS NOT NULL OR order_ref IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_shipments_awb ON shipments(account_id, awb) WHERE awb IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_order ON shipments(account_id, order_ref) WHERE order_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_shipments_hook ON shipments(hook_id, last_event_at DESC);
CREATE INDEX IF NOT EXISTS idx_shipments_contact ON shipments(contact_id, last_event_at DESC);

ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS shipments_select ON shipments;
CREATE POLICY shipments_select ON shipments FOR SELECT USING (is_account_member(account_id));
-- Written by the server only.

-- One Shiprocket API user per workspace, used only by the server.
CREATE TABLE IF NOT EXISTS shiprocket_accounts (
  account_id     UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  api_email      TEXT NOT NULL CHECK (char_length(api_email) BETWEEN 3 AND 200),
  secret_enc     TEXT NOT NULL,
  session_enc    TEXT,
  session_until  TIMESTAMPTZ,
  last_error     TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 300),
  connected_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE shiprocket_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS shiprocket_accounts_select ON shiprocket_accounts;
CREATE POLICY shiprocket_accounts_select ON shiprocket_accounts FOR SELECT USING (is_account_member(account_id, 'admin'::account_role_enum));
-- Browsers may read only these columns; the encrypted ones stay server-side.
REVOKE ALL ON shiprocket_accounts FROM anon, authenticated;
GRANT SELECT (account_id, api_email, last_error, connected_at, updated_at) ON shiprocket_accounts TO authenticated;
