// /api/instagram/media — the latest posts and reels (or, with
// ?channel=facebook, Facebook Page posts), for choosing a post in a
// comment auto-reply rule. Admins and owners.

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { explainIgError } from '@/lib/instagram/api'
import { listRecentMedia } from '@/lib/instagram/comments-api'
import { loadIgAccountForWorkspace } from '@/lib/instagram/server'
import { loadPageForWorkspace } from '@/lib/messenger/server'
import { listPagePosts } from '@/lib/messenger/comments-api'
import { explainFbPageError } from '@/lib/messenger/api'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('admin')
    if (new URL(request.url).searchParams.get('channel') === 'facebook') {
      const page = await loadPageForWorkspace(supabaseAdmin(), ctx.accountId)
      if (!page || page.status !== 'connected') return NextResponse.json({ error: 'not_connected' }, { status: 400 })
      try {
        const posts = await listPagePosts(page.token, page.page_id)
        return NextResponse.json({ media: posts.map((p) => ({ id: p.id, permalink: p.permalink, caption: p.message, thumbUrl: p.thumbUrl })) })
      } catch (err) {
        return NextResponse.json({ error: 'facebook_rejected', message: explainFbPageError(err, 'read') }, { status: 400 })
      }
    }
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
