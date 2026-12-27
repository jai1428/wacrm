-- 107: Facebook Messenger channel, part 3 — comments on the Page's
-- Facebook posts. They share the Instagram comment tables (102) so one
-- Inbox → Comments page and one set of auto-reply rules cover both:
--   * channel says where the comment (or rule) belongs.
--   * For Facebook, media_id is the post id ("<page>_<post>") and
--     from_username holds the commenter's name.

ALTER TABLE instagram_comments
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'instagram'
  CHECK (channel IN ('instagram', 'facebook'));
ALTER TABLE instagram_comment_rules
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'instagram'
  CHECK (channel IN ('instagram', 'facebook'));

CREATE INDEX IF NOT EXISTS idx_instagram_comments_channel
  ON instagram_comments (account_id, channel, created_at DESC);

-- Check after running:
--   SELECT count(*) FROM information_schema.columns
--    WHERE table_name IN ('instagram_comments', 'instagram_comment_rules') AND column_name = 'channel'; -- 2
