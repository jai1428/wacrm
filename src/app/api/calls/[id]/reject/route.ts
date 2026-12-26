// POST /api/calls/[id]/reject — decline an incoming WhatsApp call (roadmap #33).

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { callAction, explainCallError, loadWaConnection } from '@/lib/calls/meta'
import { loadCall } from '@/lib/calls/routes'

export const dynamic = 'force-dynamic'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    const db = supabaseAdmin()
    const call = await loadCall(db, ctx.accountId, id)
    if (!call || call.direction !== 'inbound') return NextResponse.json({ error: 'not_found' }, { status: 404 })
    if (call.status !== 'ringing') return NextResponse.json({ error: 'not_ringing' }, { status: 409 })
    const conn = await loadWaConnection(db, ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    try {
      await callAction(conn, call.call_id, 'reject')
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainCallError(err) }, { status: 400 })
    }
    await db.from('whatsapp_calls').update({ status: 'rejected', agent_id: ctx.userId, ended_at: new Date().toISOString() }).eq('id', call.id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
