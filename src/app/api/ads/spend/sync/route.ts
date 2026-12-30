import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadSpendRow, publicSettings, syncSpend } from '@/lib/ads/spend-sync'
import { checkRateLimit } from '@/lib/rate-limit'

export const maxDuration = 60

/** POST /api/ads/spend/sync (admins): read the last 30 days of spend from Meta now. */
export async function POST() {
  try {
    const ctx = await requireRole('admin')
    if (!checkRateLimit(`ad-spend-sync:${ctx.accountId}`, { limit: 4, windowMs: 60_000 }).success) {
      return NextResponse.json({ error: 'Wait a minute before refreshing again.' }, { status: 429 })
    }
    const db = supabaseAdmin()
    const res = await syncSpend(db, ctx.accountId, 30)
    const row = await loadSpendRow(db, ctx.accountId)
    if (!res.ok) return NextResponse.json({ error: res.error, settings: row ? publicSettings(row) : null }, { status: res.error === 'not_connected' ? 404 : 502 })
    return NextResponse.json({ ok: true, rows: res.rows, settings: row ? publicSettings(row) : null })
  } catch (err) {
    return toErrorResponse(err)
  }
}
