// /api/whatsapp/block — block list for the WhatsApp number (roadmap #39).
//
//   GET                               admins: blocked contacts, and numbers
//                                     blocked on WhatsApp outside Metawox
//   POST { contactId, action }        agents and up: block / unblock a contact
//
// Meta only lets a business block someone who messaged in the last 24
// hours. Outside that window the contact is still marked blocked in
// Metawox (left out of broadcasts) and the answer says so.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadWaConnection } from '@/lib/calls/meta'
import {
  blockWaUser,
  explainNumberError,
  listBlockedWaUsers,
  unblockWaUser,
  type BlockedUser,
} from '@/lib/whatsapp/number-tools'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digits = (v: string | null | undefined) => (v ?? '').replace(/[^\d]/g, '')

type ContactRow = { id: string; name: string | null; phone: string | null; wa_user_id: string | null; wa_blocked_at: string | null }

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const db = supabaseAdmin()
    const { data: local } = await db
      .from('contacts')
      .select('id, name, phone, wa_user_id, wa_blocked_at')
      .eq('account_id', ctx.accountId)
      .not('wa_blocked_at', 'is', null)
      .order('wa_blocked_at', { ascending: false })
      .limit(500)
    const conn = await loadWaConnection(db, ctx.accountId)
    let remote: BlockedUser[] = []
    let remoteError: string | null = null
    if (conn) {
      try {
        remote = await listBlockedWaUsers({ phoneNumberId: conn.phoneNumberId, token: conn.token })
      } catch (err) {
        remoteError = explainNumberError(err)
      }
    }
    const onWa = (c: ContactRow) =>
      remote.some((r) => (r.phone && digits(r.phone) === digits(c.phone)) || (r.userId && r.userId === c.wa_user_id))
    const rows = ((local ?? []) as ContactRow[]).map((c) => ({
      contactId: c.id,
      name: c.name,
      phone: c.phone,
      blockedAt: c.wa_blocked_at,
      onWhatsApp: conn && !remoteError ? onWa(c) : null,
    }))
    // Numbers blocked in WhatsApp Manager or another tool.
    const known = new Set(rows.flatMap((r) => [digits(r.phone)]).filter(Boolean))
    const elsewhere = remote
      .filter((r) => !(r.phone && known.has(digits(r.phone))) && !(local ?? []).some((c: ContactRow) => r.userId && c.wa_user_id === r.userId))
      .slice(0, 200)
    return NextResponse.json({ connected: !!conn, rows, elsewhere, remoteError })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as { contactId?: unknown; action?: unknown }
    const contactId = typeof body.contactId === 'string' && UUID.test(body.contactId) ? body.contactId : null
    const action = body.action === 'block' || body.action === 'unblock' ? body.action : null
    if (!contactId || !action) return NextResponse.json({ error: 'bad_request' }, { status: 400 })

    const db = supabaseAdmin()
    const { data: contact } = await db
      .from('contacts')
      .select('id, name, phone, wa_user_id, wa_blocked_at')
      .eq('account_id', ctx.accountId)
      .eq('id', contactId)
      .maybeSingle()
    if (!contact) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const c = contact as ContactRow
    if (!digits(c.phone) && !c.wa_user_id) return NextResponse.json({ error: 'no_whatsapp' }, { status: 400 })

    const conn = await loadWaConnection(db, ctx.accountId)
    const target = { phone: c.phone, userId: c.wa_user_id }
    let onWhatsApp = false
    let note: string | null = null
    if (conn) {
      const numberConn = { phoneNumberId: conn.phoneNumberId, token: conn.token }
      try {
        if (action === 'block') await blockWaUser(numberConn, target)
        else await unblockWaUser(numberConn, target)
        onWhatsApp = true
      } catch (err) {
        note = explainNumberError(err)
        // Blocking outside the 24-hour window still marks the contact in
        // Metawox; any other refusal stops here. Unblocking always clears
        // the Metawox mark, even if WhatsApp had no block to remove.
        const windowClosed = /24 hours/.test(note)
        if (action === 'block' && !windowClosed) {
          return NextResponse.json({ error: 'whatsapp_rejected', message: note }, { status: 400 })
        }
        if (action === 'unblock') note = null
      }
    }

    const { error } = await db
      .from('contacts')
      .update(action === 'block' ? { wa_blocked_at: new Date().toISOString(), wa_blocked_by: ctx.userId } : { wa_blocked_at: null, wa_blocked_by: null })
      .eq('account_id', ctx.accountId)
      .eq('id', c.id)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })

    await db.from('activity_log').insert({
      account_id: ctx.accountId,
      actor_user_id: ctx.userId,
      action: action === 'block' ? 'contact_blocked' : 'contact_unblocked',
      entity_type: 'whatsapp',
      entity_id: c.id,
      entity_label: c.name || c.phone || 'a contact',
      details: { on_whatsapp: onWhatsApp },
    })

    return NextResponse.json({ ok: true, blocked: action === 'block', onWhatsApp, note: conn ? note : null, connected: !!conn })
  } catch (err) {
    return toErrorResponse(err)
  }
}
