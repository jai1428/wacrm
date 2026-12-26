// POST /api/calls/[id]/end — hang up a WhatsApp call (roadmap #33).
// The webhook that follows records the exact duration.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { callAction, explainCallError, loadWaConnection } from '@/lib/calls/meta'
import { loadCall } from '@/lib/calls/routes'

export const dynamic = 'force-dynamic'

const ENDED = new Set(['completed', 'missed', 'rejected', 'failed'])

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    const db = supabaseAdmin()
    const call = await loadCall(db, ctx.accountId, id)
    if (!call) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    if (ENDED.has(call.status)) return NextResponse.json({ ok: true })
    const conn = await loadWaConnection(db, ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    let warning: string | null = null
    try {
      await callAction(conn, call.call_id, 'terminate')
    } catch (err) {
      // The call may already be over on WhatsApp's side; still close it here.
      warning = explainCallError(err)
    }
    const now = new Date()
    const duration = call.started_at ? Math.max(0, Math.round((now.getTime() - new Date(call.started_at).getTime()) / 1000)) : null
    await db
      .from('whatsapp_calls')
      .update({
        status: call.started_at ? 'completed' : 'missed',
        ended_at: now.toISOString(),
        duration_sec: duration,
        offer_sdp: null,
        answer_sdp: null,
      })
      .eq('id', call.id)
    return NextResponse.json({ ok: true, warning })
  } catch (err) {
    return toErrorResponse(err)
  }
}
