import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { sendStoreTemplate } from '@/lib/integrations/store-process'

export const maxDuration = 60

const BUDGET_MS = 45_000
/** A cart reminder more than this late isn't sent any more. */
const LATE_MS = 24 * 60 * 60 * 1000

interface DueCart {
  id: string
  account_id: string
  contact_id: string | null
  created_at: string
  send_at: string
  template_name: string | null
  template_language: string | null
  params: unknown
}

/**
 * Abandoned carts (roadmap #26): sends the recovery template for carts
 * whose wait is over and that haven't become an order. Run every 10
 * minutes by the Supabase scheduler (migration 093).
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const { data, error } = await db
    .from('store_carts')
    .select('id, account_id, contact_id, created_at, send_at, template_name, template_language, params')
    .eq('status', 'open')
    .lte('send_at', new Date().toISOString())
    .order('send_at')
    .limit(100)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let sent = 0
  let skipped = 0
  let failed = 0
  for (const c of (data ?? []) as DueCart[]) {
    if (Date.now() - started > BUDGET_MS) break
    const skip = async (why: string) => {
      await db.from('store_carts').update({ status: 'skipped', last_error: why, updated_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'open')
      skipped++
    }
    if (!c.contact_id || !c.template_name || !c.template_language) {
      await skip('No contact or message')
      continue
    }
    if (Date.now() - Date.parse(c.send_at) > LATE_MS) {
      await skip('Too late to send')
      continue
    }
    // They ordered since, maybe from another device: no reminder.
    const { data: ordered } = await db
      .from('store_orders')
      .select('id')
      .eq('account_id', c.account_id)
      .eq('contact_id', c.contact_id)
      .gte('created_at', c.created_at)
      .limit(1)
    if (ordered && ordered.length) {
      await db
        .from('store_carts')
        .update({ status: 'recovered', recovered_at: new Date().toISOString(), order_id: ordered[0].id, updated_at: new Date().toISOString() })
        .eq('id', c.id)
        .eq('status', 'open')
      skipped++
      continue
    }
    // Claim it so an overlapping run can't send it twice.
    const { data: claimed } = await db
      .from('store_carts')
      .update({ status: 'sent', sent_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', c.id)
      .eq('status', 'open')
      .select('id')
    if (!claimed || claimed.length === 0) continue

    try {
      const params = Array.isArray(c.params) ? c.params.filter((p): p is string => typeof p === 'string') : []
      await sendStoreTemplate(db, c.account_id, c.contact_id, { name: c.template_name, language: c.template_language }, params)
      sent++
    } catch (err) {
      await db
        .from('store_carts')
        .update({ status: 'failed', last_error: (err instanceof Error ? err.message : 'Not sent').slice(0, 500) })
        .eq('id', c.id)
      failed++
    }
  }
  return NextResponse.json({ sent, skipped, failed })
}
