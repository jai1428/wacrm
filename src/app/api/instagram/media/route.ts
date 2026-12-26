// /api/instagram/media — the latest posts and reels, for choosing a post
// in a comment auto-reply rule (roadmap #35). Admins and owners.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { explainIgError } from '@/lib/instagram/api'
import { listRecentMedia } from '@/lib/instagram/comments-api'
import { loadIgAccountForWorkspace } from '@/lib/instagram/server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const ig = await loadIgAccountForWorkspace(supabaseAdmin(), ctx.accountId)
    if (!ig || ig.status !== 'connected') return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    try {
      return NextResponse.json({ media: await listRecentMedia(ig.token) })
    } catch (err) {
      return NextResponse.json({ error: 'instagram_rejected', message: explainIgError(err) }, { status: 400 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
