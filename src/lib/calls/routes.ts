// Shared pieces for the /api/calls routes (roadmap #33).

import type { SupabaseClient } from '@supabase/supabase-js'

export const MAX_SDP = 20_000

/** A session description from the browser: text that looks like SDP and isn't huge. */
export function cleanSdp(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const sdp = v.trim()
  if (sdp.length < 20 || sdp.length > MAX_SDP || !sdp.startsWith('v=0')) return null
  return sdp.endsWith('\r\n') ? sdp : `${sdp.replace(/\r?\n/g, '\r\n')}\r\n`
}

export interface CallRow {
  id: string
  account_id: string
  call_id: string
  direction: 'inbound' | 'outbound'
  status: string
  agent_id: string | null
  started_at: string | null
  conversation_id: string | null
}

export async function loadCall(db: SupabaseClient, accountId: string, id: string): Promise<CallRow | null> {
  const { data } = await db
    .from('whatsapp_calls')
    .select('id, account_id, call_id, direction, status, agent_id, started_at, conversation_id')
    .eq('id', id)
    .eq('account_id', accountId)
    .maybeSingle()
  return (data as CallRow | null) ?? null
}

/** Free-form messages (like the permission request) need the 24-hour window. */
export function windowOpen(lastInboundAt: string | null | undefined, now = Date.now()): boolean {
  return !!lastInboundAt && now - new Date(lastInboundAt).getTime() < 24 * 3600_000
}
