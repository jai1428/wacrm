// /api/instagram/comments/[id] — act on one comment (roadmap #35).
// PATCH { action: 'reply' | 'private', text }  reply publicly or by DM ({whatsapp_link} filled, #60)
//       { action: 'hide' | 'unhide' | 'done' | 'reopen' }

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { setCommentHidden } from '@/lib/instagram/comments-api'
import { loadComment, privateReply, publicReply } from '@/lib/instagram/comments'
import { explainIgError } from '@/lib/instagram/api'
import { loadIgAccountForWorkspace } from '@/lib/instagram/server'
import { loadPageForWorkspace } from '@/lib/messenger/server'
import { setFbCommentHidden } from '@/lib/messenger/comments-api'
import { fbPrivateReply, fbPublicReply } from '@/lib/messenger/comments'
import { explainFbPageError } from '@/lib/messenger/api'
import { fillReplyLink } from '@/lib/intent/server'

export const dynamic = 'force-dynamic'

const ACTIONS = new Set(['reply', 'private', 'hide', 'unhide', 'done', 'reopen'])

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; text?: unknown }
    const action = typeof body.action === 'string' ? body.action : ''
    if (!ACTIONS.has(action)) return NextResponse.json({ error: 'bad_action' }, { status: 400 })
    const db = supabaseAdmin()
    const comment = await loadComment(db, ctx.accountId, id)
    if (!comment) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    if (action === 'done' || action === 'reopen') {
      await db.from('instagram_comments').update({ done: action === 'done' }).eq('id', comment.id)
      return NextResponse.json({ ok: true })
    }

    if (comment.channel === 'facebook') {
      const page = await loadPageForWorkspace(db, ctx.accountId)
      if (!page || page.status !== 'connected') return NextResponse.json({ error: 'not_connected' }, { status: 400 })
      if (action === 'hide' || action === 'unhide') {
        try {
          await setFbCommentHidden(page.token, comment.comment_id, action === 'hide')
        } catch (err) {
          return NextResponse.json({ error: 'facebook_rejected', message: explainFbPageError(err, 'manage') }, { status: 400 })
        }
        await db.from('instagram_comments').update({ hidden: action === 'hide' }).eq('id', comment.id)
        return NextResponse.json({ ok: true })
      }
      const fbText = await fillReplyLink(db, ctx.accountId, comment.id, typeof body.text === 'string' ? body.text.slice(0, action === 'reply' ? 8000 : 2000) : '')
      const fbResult =
        action === 'reply'
          ? await fbPublicReply(db, page, comment, fbText, ctx.userId)
          : await fbPrivateReply(db, page, comment, fbText, { userId: ctx.userId, bot: false })
      if (!fbResult.ok) return NextResponse.json({ error: 'facebook_rejected', message: fbResult.error }, { status: 400 })
      await db.from('instagram_comments').update({ done: true }).eq('id', comment.id)
      return NextResponse.json(fbResult)
    }

    const ig = await loadIgAccountForWorkspace(db, ctx.accountId)
    if (!ig || ig.status !== 'connected') return NextResponse.json({ error: 'not_connected' }, { status: 400 })

    if (action === 'hide' || action === 'unhide') {
      try {
        await setCommentHidden(ig.token, comment.comment_id, action === 'hide')
      } catch (err) {
        return NextResponse.json({ error: 'instagram_rejected', message: explainIgError(err) }, { status: 400 })
      }
      await db.from('instagram_comments').update({ hidden: action === 'hide' }).eq('id', comment.id)
      return NextResponse.json({ ok: true })
    }

    // {whatsapp_link} is filled after the length cut, so it isn't cut off.
    const text = await fillReplyLink(db, ctx.accountId, comment.id, typeof body.text === 'string' ? body.text.slice(0, action === 'reply' ? 2200 : 1000) : '')
    const result =
      action === 'reply'
        ? await publicReply(db, ig, comment, text, ctx.userId)
        : await privateReply(db, ig, comment, text, { userId: ctx.userId, bot: false })
    if (!result.ok) return NextResponse.json({ error: 'instagram_rejected', message: result.error }, { status: 400 })
    await db.from('instagram_comments').update({ done: true }).eq('id', comment.id)
    return NextResponse.json(result)
  } catch (err) {
    return toErrorResponse(err)
  }
}
