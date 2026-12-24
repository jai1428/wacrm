// /api/account/deletion — delete the whole workspace (roadmap #38).
//
//   POST   { confirm: "<workspace name>" } — schedule deletion in
//          14 days. Every member sees a banner and the owner can cancel.
//   DELETE — cancel.
// Owner only (also enforced by a database trigger). The daily privacy
// job removes the data, files and member logins once the date passes.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { DELETION_GRACE_DAYS } from '@/lib/security/settings'

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('owner')
    const limit = checkRateLimit(`admin:deletion:${ctx.userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null
    if (typeof body?.confirm !== 'string' || body.confirm.trim() !== ctx.account.name.trim()) {
      return NextResponse.json({ error: 'confirm_mismatch' }, { status: 400 })
    }
    const when = new Date(Date.now() + DELETION_GRACE_DAYS * 86_400_000).toISOString()
    const { error } = await ctx.supabase
      .from('account_security')
      .upsert({ account_id: ctx.accountId, deletion_scheduled_for: when, deletion_requested_by: ctx.userId }, { onConflict: 'account_id' })
    if (error) {
      console.error('[deletion] schedule failed', error)
      return NextResponse.json({ error: 'save_failed' }, { status: 400 })
    }
    return NextResponse.json({ deletion_scheduled_for: when })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole('owner')
    const { error } = await ctx.supabase
      .from('account_security')
      .update({ deletion_scheduled_for: null, deletion_requested_by: null })
      .eq('account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 400 })
    return NextResponse.json({ deletion_scheduled_for: null })
  } catch (err) {
    return toErrorResponse(err)
  }
}
