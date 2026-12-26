// POST /api/calls/[id]/answer { sdp } — answer an incoming WhatsApp call
// from this browser (roadmap #33). The first agent to answer gets it.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { callAction, explainCallError, loadWaConnection } from '@/lib/calls/meta'
import { cleanSdp } from '@/lib/calls/routes'

export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    const body = (await request.json().catch(() => ({}))) as { sdp?: unknown }
    const sdp = cleanSdp(body.sdp)
    if (!sdp) return NextResponse.json({ error: 'bad_sdp' }, { status: 400 })
    const db = supabaseAdmin()

    // Claim the call so two agents can't both answer it.
    const { data: claimed } = await db
      .from('whatsapp_calls')
      .update({ status: 'connecting', agent_id: ctx.userId })
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .eq('direction', 'inbound')
      .eq('status', 'ringing')
      .select('id, call_id')
      .maybeSingle()
    if (!claimed) return NextResponse.json({ error: 'taken' }, { status: 409 })

    const conn = await loadWaConnection(db, ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    try {
      await callAction(conn, claimed.call_id as string, 'pre_accept', sdp)
      await callAction(conn, claimed.call_id as string, 'accept', sdp)
    } catch (err) {
      const message = explainCallError(err)
      await db.from('whatsapp_calls').update({ status: 'failed', error: message.slice(0, 300) }).eq('id', claimed.id)
      return NextResponse.json({ error: 'whatsapp_rejected', message }, { status: 400 })
    }
    await db.from('whatsapp_calls').update({ status: 'in_progress', started_at: new Date().toISOString() }).eq('id', claimed.id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
