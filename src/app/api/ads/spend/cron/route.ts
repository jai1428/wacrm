import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { syncSpend } from '@/lib/ads/spend-sync'
import { authorizeCron } from '@/lib/cron/auth'

export const maxDuration = 60

const BUDGET_MS = 45_000

/**
 * Ad spend (roadmap #61): re-reads the last 3 days of spend for every
 * connected ad account. Run every 3 hours by the Supabase scheduler
 * (migration 113); oldest sync first, so a slow run catches up next time.
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  const { data, error } = await db
    .from('ad_spend_settings')
    .select('account_id')
    .order('last_synced_at', { ascending: true, nullsFirst: true })
    .limit(100)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let synced = 0
  let failed = 0
  for (const r of data ?? []) {
    if (Date.now() - started > BUDGET_MS) break
    const res = await syncSpend(db, r.account_id as string, 3)
    if (res.ok) synced++
    else failed++
  }
  return NextResponse.json({ ok: true, synced, failed })
}
