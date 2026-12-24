import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { capiEvent, MAX_ATTEMPTS, sendCapiEvents, skipReason, type QueuedEvent } from '@/lib/ads/conversions'
import { authorizeCron } from '@/lib/cron/auth'
import { loadWabaCredentials } from '@/lib/whatsapp/template-route-helpers'

export const maxDuration = 60

const BUDGET_MS = 45_000

interface Row {
  id: string
  account_id: string
  event_name: 'QualifiedLead' | 'Purchase'
  value: number | string | null
  currency: string | null
  event_time: string
  attempts: number
  ad_clicks: { ctwa_clid: string | null } | null
}

/**
 * Click-to-WhatsApp ads (roadmap #23): sends queued conversions (qualified
 * leads, won deals) to Meta's Conversions API for workspaces that turned
 * it on. Run every 5 minutes by the Supabase scheduler (migration 088).
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const { data, error } = await db
    .from('ad_conversion_events')
    .select('id, account_id, event_name, value, currency, event_time, attempts, ad_clicks(ctwa_clid)')
    .eq('status', 'pending')
    .order('created_at')
    .limit(200)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const byAccount = new Map<string, Row[]>()
  for (const r of (data ?? []) as unknown as Row[]) {
    const list = byAccount.get(r.account_id) ?? []
    list.push(r)
    byAccount.set(r.account_id, list)
  }

  let sent = 0
  let failed = 0
  let skipped = 0
  for (const [accountId, rows] of byAccount) {
    if (Date.now() - started > BUDGET_MS) break

    const { data: settings } = await db
      .from('ad_conversion_settings')
      .select('enabled, dataset_id')
      .eq('account_id', accountId)
      .maybeSingle()
    // Turned off after queuing: leave them pending in case it comes back on.
    if (!settings?.enabled || !settings.dataset_id) continue

    const creds = await loadWabaCredentials(db, accountId)
    if (!creds.ok) {
      await db.from('ad_conversion_settings').update({ last_error: 'WhatsApp is not connected.' }).eq('account_id', accountId)
      continue
    }

    const ready: { row: Row; event: Record<string, unknown> }[] = []
    for (const row of rows) {
      const queued: QueuedEvent = { ...row, ctwa_clid: row.ad_clicks?.ctwa_clid ?? null }
      const reason = skipReason(queued)
      if (reason) {
        await db.from('ad_conversion_events').update({ status: 'skipped', last_error: reason }).eq('id', row.id)
        skipped++
      } else {
        ready.push({ row, event: capiEvent(queued, creds.wabaId) })
      }
    }
    if (ready.length === 0) continue

    const result = await sendCapiEvents(settings.dataset_id, creds.accessToken, ready.map((x) => x.event))
    const now = new Date().toISOString()
    if (result.ok) {
      await db
        .from('ad_conversion_events')
        .update({ status: 'sent', sent_at: now, last_error: null })
        .in('id', ready.map((x) => x.row.id))
      await db.from('ad_conversion_settings').update({ last_sent_at: now, last_error: null }).eq('account_id', accountId)
      sent += ready.length
    } else {
      for (const { row } of ready) {
        const attempts = row.attempts + 1
        await db
          .from('ad_conversion_events')
          .update({ attempts, last_error: result.error, status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending' })
          .eq('id', row.id)
      }
      await db.from('ad_conversion_settings').update({ last_error: result.error }).eq('account_id', accountId)
      failed += ready.length
    }
  }

  return NextResponse.json({ sent, failed, skipped })
}
