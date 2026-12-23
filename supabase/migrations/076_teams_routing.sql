-- 076: teams and automatic chat assignment (round-robin).
--
-- Teams group agents. Routing hands each new or unassigned chat to the
-- eligible agent who was assigned a chat least recently, optionally only
-- agents who are online, optionally only one team. Viewers never get chats.

CREATE TABLE IF NOT EXISTS teams (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, name)
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id     UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id  UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS routing_settings (
  account_id   UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  enabled      BOOLEAN NOT NULL DEFAULT FALSE,
  team_id      UUID REFERENCES teams(id) ON DELETE SET NULL,
  online_only  BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- When each agent last got a chat from routing; the oldest goes next.
CREATE TABLE IF NOT EXISTS routing_state (
  account_id        UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_assigned_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (account_id, user_id)
);

ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE routing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE routing_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS teams_select ON teams;
DROP POLICY IF EXISTS teams_write ON teams;
CREATE POLICY teams_select ON teams FOR SELECT USING (is_account_member(account_id));
CREATE POLICY teams_write ON teams FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (is_account_member(account_id, 'admin'));

DROP POLICY IF EXISTS team_members_select ON team_members;
DROP POLICY IF EXISTS team_members_write ON team_members;
CREATE POLICY team_members_select ON team_members FOR SELECT USING (is_account_member(account_id));
CREATE POLICY team_members_write ON team_members FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (
    is_account_member(account_id, 'admin')
    AND EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.account_id = team_members.account_id)
    AND EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = team_members.user_id AND p.account_id = team_members.account_id)
  );

DROP POLICY IF EXISTS routing_settings_select ON routing_settings;
DROP POLICY IF EXISTS routing_settings_write ON routing_settings;
CREATE POLICY routing_settings_select ON routing_settings FOR SELECT USING (is_account_member(account_id));
CREATE POLICY routing_settings_write ON routing_settings FOR ALL
  USING (is_account_member(account_id, 'admin'))
  WITH CHECK (
    is_account_member(account_id, 'admin')
    AND (team_id IS NULL OR EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id AND t.account_id = routing_settings.account_id))
  );

DROP POLICY IF EXISTS routing_state_select ON routing_state;
CREATE POLICY routing_state_select ON routing_state FOR SELECT USING (is_account_member(account_id));

-- Picks the next agent and records the pick. NULL when routing finds
-- nobody (no eligible agent, or nobody online when online_only).
-- p_team_id / p_online_only override the saved settings when given.
CREATE OR REPLACE FUNCTION pick_next_agent(
  p_account_id  UUID,
  p_team_id     UUID DEFAULT NULL,
  p_online_only BOOLEAN DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings routing_settings%ROWTYPE;
  v_team     UUID;
  v_online   BOOLEAN;
  v_agent    UUID;
BEGIN
  IF auth.role() <> 'service_role' AND NOT is_account_member(p_account_id, 'agent') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  -- One pick at a time per workspace, so two chats arriving together
  -- don't both go to the same agent.
  INSERT INTO routing_settings (account_id) VALUES (p_account_id) ON CONFLICT DO NOTHING;
  SELECT * INTO v_settings FROM routing_settings WHERE account_id = p_account_id FOR UPDATE;

  v_team := COALESCE(p_team_id, v_settings.team_id);
  v_online := COALESCE(p_online_only, v_settings.online_only);

  SELECT p.user_id INTO v_agent
  FROM profiles p
  LEFT JOIN routing_state rs ON rs.account_id = p_account_id AND rs.user_id = p.user_id
  LEFT JOIN member_presence mp ON mp.user_id = p.user_id AND mp.account_id = p_account_id
  WHERE p.account_id = p_account_id
    AND p.account_role IN ('owner', 'admin', 'agent')
    AND (v_team IS NULL OR EXISTS (
      SELECT 1 FROM team_members tm WHERE tm.team_id = v_team AND tm.user_id = p.user_id
    ))
    AND (NOT v_online OR (mp.status = 'online' AND mp.last_seen_at > NOW() - INTERVAL '75 seconds'))
  ORDER BY rs.last_assigned_at ASC NULLS FIRST, p.user_id
  LIMIT 1;

  IF v_agent IS NOT NULL THEN
    INSERT INTO routing_state (account_id, user_id, last_assigned_at)
    VALUES (p_account_id, v_agent, clock_timestamp())
    ON CONFLICT (account_id, user_id) DO UPDATE SET last_assigned_at = EXCLUDED.last_assigned_at;
  END IF;

  RETURN v_agent;
END;
$$;

REVOKE ALL ON FUNCTION pick_next_agent(UUID, UUID, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pick_next_agent(UUID, UUID, BOOLEAN) TO authenticated, service_role;

-- Assigns an open, unassigned chat when routing is on. Returns the
-- agent, or NULL when nothing was done. Service role only (webhook).
CREATE OR REPLACE FUNCTION auto_assign_conversation(p_conversation_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv  conversations%ROWTYPE;
  v_agent UUID;
BEGIN
  SELECT * INTO v_conv FROM conversations WHERE id = p_conversation_id;
  IF NOT FOUND OR v_conv.assigned_agent_id IS NOT NULL OR v_conv.status = 'closed' THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM routing_settings WHERE account_id = v_conv.account_id AND enabled) THEN
    RETURN NULL;
  END IF;

  v_agent := pick_next_agent(v_conv.account_id);
  IF v_agent IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE conversations
     SET assigned_agent_id = v_agent
   WHERE id = p_conversation_id
     AND assigned_agent_id IS NULL;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  RETURN v_agent;
END;
$$;

REVOKE ALL ON FUNCTION auto_assign_conversation(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auto_assign_conversation(UUID) TO service_role;
