import { NextResponse, after } from 'next/server'

import { supabaseAdmin } from '@/lib/flows/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { runDueBroadcasts } from '@/lib/broadcasts/runner'

// One run starts slices for up to 45 s; a slice that has started always
// finishes (150 recipients), so a run stays well inside this limit.
export const maxDuration = 300

const BUDGET_MS = 45_000
const SLICE = 150

/**
 * Server broadcasts (migration 128): starts scheduled broadcasts when
 * they are due and keeps sending the rest. Called every minute by the
 * Supabase scheduler. Answers at once; the sending carries on after.
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  after(async () => {
    try {
      const r = await runDueBroadcasts(db, { budgetMs: BUDGET_MS, sliceSize: SLICE })
      if (r.broadcasts > 0) console.log('[broadcast runner]', JSON.stringify(r))
    } catch (err) {
      console.error('[broadcast runner] failed:', err instanceof Error ? err.message : err)
    }
  })
  return NextResponse.json({ ok: true }, { status: 202 })
}
