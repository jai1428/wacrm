-- 079: sequences - stop an automation's remaining steps when the contact replies.
--
-- An automation with stop_on_reply = true is a sequence: send, wait,
-- send again... When the contact sends any message, their waiting runs
-- of such automations are cancelled so they don't get follow-ups after
-- they've answered.

ALTER TABLE automations ADD COLUMN IF NOT EXISTS stop_on_reply BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE automation_pending_executions
  DROP CONSTRAINT IF EXISTS automation_pending_executions_status_check;
ALTER TABLE automation_pending_executions
  ADD CONSTRAINT automation_pending_executions_status_check
  CHECK (status IN (
    'pending', 'running', 'done', 'failed',
    'awaiting_reply', 'expired', 'superseded', 'cancelled'
  ));

CREATE INDEX IF NOT EXISTS idx_automation_pending_contact_waiting
  ON automation_pending_executions(account_id, contact_id)
  WHERE status = 'pending';

-- Cancels the contact's waiting steps in stop-on-reply automations.
-- Returns how many were cancelled. Server (webhook) only.
CREATE OR REPLACE FUNCTION cancel_sequences_on_reply(p_account_id UUID, p_contact_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE automation_pending_executions pe
     SET status = 'cancelled'
    FROM automations a
   WHERE a.id = pe.automation_id
     AND a.stop_on_reply
     AND pe.account_id = p_account_id
     AND pe.contact_id = p_contact_id
     AND pe.status = 'pending';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION cancel_sequences_on_reply(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cancel_sequences_on_reply(UUID, UUID) TO service_role;
