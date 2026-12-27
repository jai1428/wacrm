// /api/calls/permission — may we call this customer? (roadmap #33)
//   GET  ?conversationId=  { status, canCall, canAsk, windowOpen, expiresAt }
//   POST { conversationId } send WhatsApp's "allow calls" request

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { explainCallError, getCallPermission, loadWaConnection, sendCallPermissionRequest } from '@/lib/calls/meta'
import { windowOpen } from '@/lib/calls/routes'
import { normalizePhone } from '@/lib/whatsapp/phone-utils'

export const dynamic = 'force-dynamic'

async function target(accountId: string, conversationId: string) {
  const { data: conv } = await supabaseAdmin()
    .from('conversations')
    .select('id, channel, last_inbound_at, contact:contacts(id, phone)')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .maybeSingle()
  const contact = (Array.isArray(conv?.contact) ? conv?.contact[0] : conv?.contact) as { id: string; phone: string | null } | null
  if (!conv || !contact || conv.channel === 'instagram' || conv.channel === 'messenger') return null
  const phone = normalizePhone(contact.phone ?? '')
  if (!phone) return null
  return { conversationId: conv.id as string, phone, windowOpen: windowOpen(conv.last_inbound_at as string | null) }
}

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const id = new URL(request.url).searchParams.get('conversationId') ?? ''
    const t = await target(ctx.accountId, id)
    if (!t) return NextResponse.json({ error: 'not_callable' }, { status: 400 })
    const conn = await loadWaConnection(supabaseAdmin(), ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    try {
      const p = await getCallPermission(conn, t.phone)
      return NextResponse.json({ ...p, windowOpen: t.windowOpen })
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainCallError(err) }, { status: 400 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as { conversationId?: unknown; text?: unknown }
    const t = await target(ctx.accountId, typeof body.conversationId === 'string' ? body.conversationId : '')
    if (!t) return NextResponse.json({ error: 'not_callable' }, { status: 400 })
    if (!t.windowOpen) return NextResponse.json({ error: 'window_closed' }, { status: 400 })
    const text =
      typeof body.text === 'string' && body.text.trim()
        ? body.text.trim().slice(0, 1024)
        : 'May we call you on WhatsApp to help with your request?'
    const db = supabaseAdmin()
    const conn = await loadWaConnection(db, ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    let messageId: string
    try {
      messageId = await sendCallPermissionRequest(conn, t.phone, text)
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainCallError(err) }, { status: 400 })
    }
    const now = new Date().toISOString()
    await db.from('messages').insert({
      conversation_id: t.conversationId,
      sender_type: 'agent',
      sender_id: ctx.userId,
      content_type: 'text',
      content_text: text,
      message_id: messageId || null,
      status: 'sent',
    })
    await db.from('conversations').update({ last_message_text: text, last_message_at: now, updated_at: now }).eq('id', t.conversationId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
