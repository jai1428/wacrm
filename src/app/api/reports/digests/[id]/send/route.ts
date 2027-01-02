import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { runDigest } from '@/lib/reports/digest-server'

export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * POST /api/reports/digests/{id}/send — owners and admins send a digest
 * now (the last finished period), e.g. to check how it looks.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'Digest not found' }, { status: 404 })

    // RLS: only digests in the caller's own workspace are visible.
    const { data: digest } = await ctx.supabase.from('report_digests').select('id, account_id').eq('id', id).maybeSingle()
    if (!digest || digest.account_id !== ctx.accountId) return NextResponse.json({ error: 'Digest not found' }, { status: 404 })

    const db = supabaseAdmin()
    const { count } = await db
      .from('report_digest_runs')
      .select('id', { count: 'exact', head: true })
      .eq('digest_id', id)
      .eq('manual', true)
      .gte('created_at', new Date(Date.now() - 60_000).toISOString())
    if ((count ?? 0) > 0) return NextResponse.json({ error: 'Wait a minute before sending this digest again.' }, { status: 429 })

    const result = await runDigest(db, id, { manual: true })
    if (!result) return NextResponse.json({ error: 'Digest not found' }, { status: 404 })
    return NextResponse.json({ period: result.period, summary: result.summary, lines: result.lines })
  } catch (err) {
    return toErrorResponse(err)
  }
}
