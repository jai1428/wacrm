import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

export const maxDuration = 60

const BUDGET_MS = 45_000
/** A reminder more than this late isn't useful any more. */
const LATE_MS = 2 * 60 * 60 * 1000

interface Due {
  id: string
  account_id: string
  send_at: string
  template_name: string
  template_language: string
  params: unknown
  bookings: { status: string; start_at: string; contact_id: string; contacts: { phone: string | null } | null } | null
}

/**
 * Booking reminders (roadmap #31): sends WhatsApp template reminders that
 * are due. Run every 5 minutes by the Supabase scheduler (migration 091).
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const { data, error } = await db
    .from('booking_reminders')
    .select('id, account_id, send_at, template_name, template_language, params, bookings(status, start_at, contact_id, contacts(phone))')
    .eq('status', 'pending')
    .lte('send_at', new Date().toISOString())
    .order('send_at')
    .limit(100)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let sent = 0
  let skipped = 0
  let failed = 0
  for (const r of (data ?? []) as unknown as Due[]) {
    if (Date.now() - started > BUDGET_MS) break
    const skip = async (why: string) => {
      await db.from('booking_reminders').update({ status: 'skipped', last_error: why }).eq('id', r.id).eq('status', 'pending')
      skipped++
    }
    const b = r.bookings
    if (!b || b.status !== 'booked') {
      await skip('Booking cancelled')
      continue
    }
    if (Date.now() - Date.parse(r.send_at) > LATE_MS) {
      await skip('Too late to send')
      continue
    }
    if (Date.parse(b.start_at) < Date.now()) {
      await skip('The booking has already started')
      continue
    }
    // Claim it so an overlapping run can't send it twice.
    const { data: claimed } = await db
      .from('booking_reminders')
      .update({ status: 'sent', sent_at: new Date().toISOString() })
      .eq('id', r.id)
      .eq('status', 'pending')
      .select('id')
    if (!claimed || claimed.length === 0) continue

    try {
      let conversationId: string | null = null
      const { data: conv } = await db
        .from('conversations')
        .select('id')
        .eq('account_id', r.account_id)
        .eq('contact_id', b.contact_id)
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle()
      conversationId = conv?.id ?? null
      if (!conversationId) {
        const digits = (b.contacts?.phone ?? '').replace(/\D/g, '')
        if (!digits) throw new Error('The contact has no phone number.')
        conversationId = (await resolveConversationByPhone(db, r.account_id, `+${digits}`)).conversationId
      }
      await sendMessageToConversation(db, r.account_id, {
        conversationId,
        messageType: 'template',
        templateName: r.template_name,
        templateLanguage: r.template_language,
        templateParams: Array.isArray(r.params) ? r.params.filter((p): p is string => typeof p === 'string') : [],
      })
      sent++
    } catch (err) {
      await db
        .from('booking_reminders')
        .update({ status: 'failed', last_error: (err instanceof Error ? err.message : 'Not sent').slice(0, 500) })
        .eq('id', r.id)
      failed++
    }
  }
  return NextResponse.json({ sent, skipped, failed })
}
