import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { runDigest } from '@/lib/reports/digest-server'

export const maxDuration = 60

const BUDGET_MS = 45_000

/**
 * Report digests (roadmap #74): sends every digest that is due. Called
 * every 10 minutes by the Supabase scheduler (migration 124). Each due
 * digest is claimed (moved to its next time) before it's sent, so two
 * runs never send the same one twice.
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  let sent = 0
  let failed = 0
  while (Date.now() - started < BUDGET_MS) {
    const { data, error } = await db.rpc('report_digests_claim', { p_limit: 5 })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const due = (data ?? []) as { id: string; due_at: string }[]
    if (!due.length) break
    for (const d of due) {
      try {
        // The period is worked out from the time it was due, so a late run still covers the right days.
        await runDigest(db, d.id, { at: new Date(d.due_at) })
        sent++
      } catch (err) {
        failed++
        console.error('[report digests] send failed:', d.id, err)
        await db.from('report_digests').update({ last_status: 'Could not be sent; will try at the next time' }).eq('id', d.id)
      }
    }
  }
  return NextResponse.json({ ok: true, sent, failed })
}
