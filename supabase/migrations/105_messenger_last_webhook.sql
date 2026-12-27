-- When Facebook last delivered a Messenger webhook for the Page.
alter table public.messenger_pages add column if not exists last_webhook_at timestamptz;
