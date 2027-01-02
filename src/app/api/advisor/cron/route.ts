import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { writeWeeklyAdvice } from '@/lib/advisor/server'
import { authorizeCron } from '@/lib/cron/auth'

export const maxDuration = 60

const BUDGET_MS = 40_000

/**
 * Weekly business advice (roadmap #75): writes it for every workspace
 * whose time has come. Called every 15 minutes by the Supabase scheduler
 * (migration 131). Each workspace is claimed (moved to next week) first,
 * so two runs never write the same week twice.
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const started = Date.now()
  let written = 0
  let failed = 0
  while (Date.now() - started < BUDGET_MS) {
    const { data, error } = await db.rpc('advisor_claim', { p_limit: 3 })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const due = (data ?? []) as { account_id: string }[]
    if (!due.length) break
    for (const d of due) {
      try {
        if (await writeWeeklyAdvice(db, d.account_id)) written++
      } catch (err) {
        failed++
        console.error('[advisor] weekly advice failed:', d.account_id, err)
      }
    }
  }
  return NextResponse.json({ ok: true, written, failed })
}
