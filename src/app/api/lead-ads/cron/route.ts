import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { authorizeCron } from '@/lib/cron/auth'
import { pollAll } from '@/lib/lead-ads/sync'

export const maxDuration = 60

/**
 * Meta Lead Ads (roadmap #72): every 15 minutes (migration 115) reads the
 * last two days of leads of every switched-on form and brings in any the
 * webhook missed. Leads already received are skipped.
 */
export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const res = await pollAll(db)
  return NextResponse.json({ ok: true, ...res })
}
