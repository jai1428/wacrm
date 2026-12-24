// POST /api/contacts/[id]/erase — delete a person and everything about
// them: chats, media files, notes, field values, orders, form answers,
// history (roadmap #38, right to erasure). Owners and admins.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { storagePathsFor } from '@/lib/security/media-paths'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const limit = checkRateLimit(`admin:erase:${ctx.userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    // Same-account check before calling the definer function.
    const { data: contact } = await ctx.supabase.from('contacts').select('id').eq('id', id).eq('account_id', ctx.accountId).maybeSingle()
    if (!contact) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    const { data: media, error } = await ctx.supabase.rpc('erase_contact', { p_contact_id: id })
    if (error) {
      console.error('[erase] failed', error)
      return NextResponse.json({ error: 'erase_failed' }, { status: 400 })
    }

    let filesRemoved = 0
    const db = supabaseAdmin()
    for (const [bucket, paths] of storagePathsFor((media as string[] | null) ?? [], ctx.accountId)) {
      for (let i = 0; i < paths.length; i += 100) {
        const { data } = await db.storage.from(bucket).remove(paths.slice(i, i + 100))
        filesRemoved += data?.length ?? 0
      }
    }
    return NextResponse.json({ ok: true, filesRemoved })
  } catch (err) {
    return toErrorResponse(err)
  }
}
