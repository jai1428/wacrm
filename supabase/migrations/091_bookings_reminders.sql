-- 091: Bookings and WhatsApp reminders (roadmap #31)
--
-- An incoming webhook can be marked as a booking source (Calendly,
-- Cal.com, a booking form). Each booking is kept with its time, and
-- reminders (for example 1 day and 1 hour before) are queued and sent as
-- WhatsApp templates. A cancelled booking stops its pending reminders.

CREATE TABLE IF NOT EXISTS bookings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  hook_id     UUID REFERENCES inbound_hooks(id) ON DELETE SET NULL,
  contact_id  UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL CHECK (char_length(external_id) BETWEEN 1 AND 500),
  title       TEXT CHECK (title IS NULL OR char_length(title) <= 200),
  start_at    TIMESTAMPTZ NOT NULL,
  link        TEXT CHECK (link IS NULL OR char_length(link) <= 1000),
  time_zone   TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  status      TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'canceled')),
  canceled_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_bookings_account_start ON bookings(account_id, start_at);
CREATE INDEX IF NOT EXISTS idx_bookings_contact ON bookings(contact_id, start_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_hook ON bookings(hook_id, start_at DESC);

ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS bookings_select ON bookings;
CREATE POLICY bookings_select ON bookings FOR SELECT USING (is_account_member(account_id));
-- Written by the server only.

CREATE TABLE IF NOT EXISTS booking_reminders (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  booking_id  UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  send_at     TIMESTAMPTZ NOT NULL,
  minutes_before INTEGER NOT NULL CHECK (minutes_before BETWEEN 5 AND 10080),
  template_name     TEXT NOT NULL,
  template_language TEXT NOT NULL,
  params      JSONB NOT NULL DEFAULT '[]'::jsonb,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  last_error  TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  sent_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_booking_reminders_due ON booking_reminders(send_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_booking_reminders_booking ON booking_reminders(booking_id);

ALTER TABLE booking_reminders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS booking_reminders_select ON booking_reminders;
CREATE POLICY booking_reminders_select ON booking_reminders FOR SELECT USING (is_account_member(account_id));

-- Sender: every 5 minutes (same token as the other Metawox schedulers).
SELECT cron.unschedule(jobname) FROM cron.job WHERE jobname = 'metawox-booking-reminders-cron';
SELECT cron.schedule(
  'metawox-booking-reminders-cron',
  '*/5 * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/bookings/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
