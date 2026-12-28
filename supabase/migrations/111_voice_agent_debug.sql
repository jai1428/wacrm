-- 111: Voice AI agent (roadmap #34A) — an IP-free summary of both sides'
-- call setup (SDP), to diagnose calls where audio doesn't flow.
ALTER TABLE whatsapp_calls ADD COLUMN IF NOT EXISTS ai_debug JSONB;
-- Check: SELECT count(*) FROM information_schema.columns WHERE table_name = 'whatsapp_calls' AND column_name = 'ai_debug'; -- 1
