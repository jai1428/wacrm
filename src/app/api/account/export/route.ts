// /api/account/export — download the workspace's data as a ZIP of CSV
// files (roadmap #38). Owners and admins. Logged in the activity log.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { buildWorkspaceExport } from '@/lib/security/export'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const limit = checkRateLimit(`admin:export:${ctx.accountId}`, { limit: 3, windowMs: 10 * 60_000 })
    if (!limit.success) return rateLimitResponse(limit)

    const db = supabaseAdmin()
    const result = await buildWorkspaceExport(db, ctx.accountId, ctx.account.name)

    await db.from('activity_log').insert({
      account_id: ctx.accountId,
      actor_user_id: ctx.userId,
      action: 'exported',
      entity_type: 'workspace',
      entity_label: ctx.account.name.slice(0, 120),
      details: { counts: result.counts },
    })

    const day = new Date().toISOString().slice(0, 10)
    return new NextResponse(new Uint8Array(result.zip), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="metawox-export-${day}.zip"`,
        'Cache-Control': 'no-store',
      },
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
