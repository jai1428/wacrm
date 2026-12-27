// POST /api/calls/start { conversationId, sdp } — call a customer on
// WhatsApp from this browser (roadmap #33). Needs their permission.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { explainCallError, loadWaConnection, startCall } from '@/lib/calls/meta'
import { cleanSdp } from '@/lib/calls/routes'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as { conversationId?: unknown; sdp?: unknown }
    const sdp = cleanSdp(body.sdp)
    const conversationId = typeof body.conversationId === 'string' ? body.conversationId : ''
    if (!sdp || !conversationId) return NextResponse.json({ error: 'bad_request' }, { status: 400 })
    const db = supabaseAdmin()

    const { data: conv } = await db
      .from('conversations')
      .select('id, channel, contact:contacts(id, name, phone)')
      .eq('id', conversationId)
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    const contact = (Array.isArray(conv?.contact) ? conv?.contact[0] : conv?.contact) as { id: string; name: string | null; phone: string | null } | null
    if (!conv || !contact) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    if (conv.channel === 'instagram' || conv.channel === 'messenger') return NextResponse.json({ error: conv.channel }, { status: 400 })
    const to = normalizePhone(contact.phone ?? '')
    if (!to) return NextResponse.json({ error: 'no_phone' }, { status: 400 })

    // One call at a time per agent.
    const { data: busy } = await db
      .from('whatsapp_calls')
      .select('id')
      .eq('account_id', ctx.accountId)
      .eq('agent_id', ctx.userId)
      .in('status', ['ringing', 'connecting', 'in_progress'])
      .gte('created_at', new Date(Date.now() - 3 * 3600_000).toISOString())
      .limit(1)
    if (busy?.length) return NextResponse.json({ error: 'busy' }, { status: 409 })

    const conn = await loadWaConnection(db, ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    let callId: string
    try {
      callId = await startCall(conn, to, sdp)
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainCallError(err) }, { status: 400 })
    }
    const { data: row, error } = await db
      .from('whatsapp_calls')
      .insert({
        account_id: ctx.accountId,
        call_id: callId,
        direction: 'outbound',
        status: 'ringing',
        contact_id: contact.id,
        conversation_id: conv.id,
        customer_number: to,
        customer_name: contact.name,
        agent_id: ctx.userId,
      })
      .select('id')
      .single()
    if (error) {
      // The webhook may have created nothing yet; this should not happen, but
      // never leave a live call without a row.
      console.error('[calls] outbound insert failed:', error.message)
      return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    }
    return NextResponse.json({ id: row.id, callId })
  } catch (err) {
    return toErrorResponse(err)
  }
}
