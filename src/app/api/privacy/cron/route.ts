import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { runPrivacyJob } from '@/lib/security/purge'

export const maxDuration = 60

/**
 * Privacy job (roadmap #38): scheduled workspace deletions and data
 * retention. Run hourly by the Supabase scheduler (migration 098).
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const result = await runPrivacyJob(db, Date.now() + 45_000)
    return NextResponse.json(result)
  } catch (err) {
    console.error('[privacy cron]', err)
    return NextResponse.json({ error: err instanceof Error ? err.message : 'failed' }, { status: 500 })
  }
}
