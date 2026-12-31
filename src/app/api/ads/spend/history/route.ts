import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadSpendRow, publicSettings, syncHistory } from '@/lib/ads/spend-sync'
import { checkRateLimit } from '@/lib/rate-limit'

export const maxDuration = 60

/**
 * POST /api/ads/spend/history (admins): read the ad account's whole
 * history (Meta keeps 37 months). Each call reads what fits in ~45 s and
 * says whether it's done; the screen calls again until it is.
 */
export async function POST() {
  try {
    const ctx = await requireRole('admin')
    if (!checkRateLimit(`ad-spend-history:${ctx.accountId}`, { limit: 20, windowMs: 60_000 }).success) {
      return NextResponse.json({ error: 'Wait a minute and try again.' }, { status: 429 })
    }
    const db = supabaseAdmin()
    const res = await syncHistory(db, ctx.accountId)
    const row = await loadSpendRow(db, ctx.accountId)
    if (!res.ok) return NextResponse.json({ error: res.error, settings: row ? publicSettings(row) : null }, { status: res.error === 'not_connected' ? 404 : 502 })
    return NextResponse.json({ ...res, settings: row ? publicSettings(row) : null })
  } catch (err) {
    return toErrorResponse(err)
  }
}
