-- 102: Instagram channel, part 3 — comments (roadmap #35).
--
--   * instagram_comments: comments people leave on the workspace's
--     Instagram posts and reels, with the public reply and the one
--     private reply (DM) Instagram allows per comment.
--   * instagram_comment_rules: automatic replies. When a comment matches
--     (any comment, or one containing a keyword, on all posts or one
--     post) Metawox replies publicly, privately, or both.
-- Both are read and written by the server only (RLS on, no policies).

CREATE TABLE IF NOT EXISTS instagram_comments (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id         UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  comment_id         TEXT NOT NULL UNIQUE,
  parent_id          TEXT,
  media_id           TEXT,
  media_type         TEXT,
  media_permalink    TEXT,
  media_caption      TEXT,
  media_thumb_url    TEXT,
  from_id            TEXT NOT NULL,
  from_username      TEXT,
  text               TEXT NOT NULL DEFAULT '',
  contact_id         UUID REFERENCES contacts(id) ON DELETE SET NULL,
  conversation_id    UUID REFERENCES conversations(id) ON DELETE SET NULL,
  public_reply_text  TEXT,
  public_reply_id    TEXT,
  public_replied_at  TIMESTAMPTZ,
  private_reply_text TEXT,
  private_replied_at TIMESTAMPTZ,
  replied_by         UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rule_id            UUID,
  hidden             BOOLEAN NOT NULL DEFAULT FALSE,
  done               BOOLEAN NOT NULL DEFAULT FALSE,
  last_error         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_instagram_comments_account
  ON instagram_comments (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_instagram_comments_media
  ON instagram_comments (account_id, media_id);
ALTER TABLE instagram_comments ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS instagram_comment_rules (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id     UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  keywords       TEXT[] NOT NULL DEFAULT '{}',
  media_id       TEXT,
  media_label    TEXT,
  public_reply   TEXT CHECK (public_reply IS NULL OR char_length(public_reply) <= 2200),
  private_reply  TEXT CHECK (private_reply IS NULL OR char_length(private_reply) <= 1000),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  times_used     INTEGER NOT NULL DEFAULT 0,
  created_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (public_reply IS NOT NULL OR private_reply IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_instagram_comment_rules_account
  ON instagram_comment_rules (account_id, is_active);
ALTER TABLE instagram_comment_rules ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON instagram_comment_rules;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON instagram_comment_rules
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Check after running:
--   SELECT count(*) FROM pg_tables WHERE tablename IN ('instagram_comments', 'instagram_comment_rules'); -- 2
