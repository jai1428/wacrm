-- 078: run the automation and flow schedulers every minute from Supabase.
--
-- Automations can wait between steps and flows can pause; both resume
-- only when /api/automations/cron and /api/flows/cron are called. This
-- turns on Supabase's pg_cron + pg_net and calls them every minute with
-- a random token that lives only here (read by the server with the
-- service role), so no secret has to be copied anywhere by hand.
--
-- Uses https://metawox.com; change the URL below for another domain.

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE TABLE IF NOT EXISTS public.cron_tokens (
  name        TEXT PRIMARY KEY,
  token       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- No policies: only the service role (server) can read it.
ALTER TABLE public.cron_tokens ENABLE ROW LEVEL SECURITY;

INSERT INTO public.cron_tokens (name, token)
VALUES ('scheduler', encode(gen_random_bytes(32), 'hex'))
ON CONFLICT (name) DO NOTHING;

SELECT cron.unschedule(jobname) FROM cron.job
 WHERE jobname IN ('metawox-automations-cron', 'metawox-flows-cron');

SELECT cron.schedule(
  'metawox-automations-cron',
  '* * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/automations/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);

SELECT cron.schedule(
  'metawox-flows-cron',
  '* * * * *',
  $$ SELECT net.http_get(
       url := 'https://metawox.com/api/flows/cron',
       headers := jsonb_build_object('x-cron-token', (SELECT token FROM public.cron_tokens WHERE name = 'scheduler')),
       timeout_milliseconds := 55000
     ) $$
);
