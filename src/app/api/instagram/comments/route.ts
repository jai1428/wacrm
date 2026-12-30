// /api/instagram/comments — comments on the workspace's Instagram posts
// (roadmap #35, phase 3) and Facebook Page posts (#53, part 3). Agents and up.
//   GET ?status=open|all&channel=instagram|facebook&intent=buying|<intent>&before=<iso>   list, newest first (30 a page)
//   GET ?summary=1                      { connected, open } for the sidebar

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { privateReplyOpen } from '@/lib/instagram/comments-api'
import { BUYING_INTENTS, isCommentIntent } from '@/lib/intent/intent'

export const dynamic = 'force-dynamic'

const PAGE = 30

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const db = supabaseAdmin()
    const url = new URL(request.url)

    const { data: ig } = await db
      .from('instagram_accounts')
      .select('username, status')
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    const { data: fb } = await db
      .from('messenger_pages')
      .select('name, status')
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    const igConnected = ig?.status === 'connected'
    const fbConnected = fb?.status === 'connected'
    const connected = igConnected || fbConnected
    const channelParam = url.searchParams.get('channel')
    const channel = channelParam === 'instagram' || channelParam === 'facebook' ? channelParam : null

    const { count } = await db
      .from('instagram_comments')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', ctx.accountId)
      .eq('done', false)
    const open = count ?? 0
    if (url.searchParams.get('summary') === '1') {
      return NextResponse.json({ connected, hasAccount: !!ig || !!fb, open })
    }

    let openQ = db.from('instagram_comments').select('id', { count: 'exact', head: true }).eq('account_id', ctx.accountId).eq('done', false)
    let totalQ = db.from('instagram_comments').select('id', { count: 'exact', head: true }).eq('account_id', ctx.accountId)
    if (channel) {
      openQ = openQ.eq('channel', channel)
      totalQ = totalQ.eq('channel', channel)
    }
    const [{ count: openInChannel }, { count: totalCount }] = await Promise.all([openQ, totalQ])
    const total = totalCount ?? 0

    let q = db
      .from('instagram_comments')
      .select(
        'id, channel, comment_id, parent_id, media_id, media_type, media_permalink, media_caption, media_thumb_url, from_username, text, intent, conversation_id, public_reply_text, public_replied_at, private_reply_text, private_replied_at, hidden, done, last_error, rule_id, created_at'
      )
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: false })
      .limit(PAGE + 1)
    if (url.searchParams.get('status') !== 'all') q = q.eq('done', false)
    if (channel) q = q.eq('channel', channel)
    const intentParam = url.searchParams.get('intent')
    if (intentParam === 'buying') q = q.in('intent', [...BUYING_INTENTS])
    else if (isCommentIntent(intentParam)) q = q.eq('intent', intentParam)
    const before = url.searchParams.get('before')
    if (before && !Number.isNaN(Date.parse(before))) q = q.lt('created_at', before)
    const { data, error } = await q
    if (error) {
      console.error('[instagram] comments load failed:', error.message)
      return NextResponse.json({ error: 'load_failed' }, { status: 500 })
    }

    // Rule names for comments an auto-reply answered.
    const ruleIds = [...new Set((data ?? []).map((r) => r.rule_id as string | null).filter((x): x is string => !!x))]
    const ruleNames = new Map<string, string>()
    if (ruleIds.length) {
      const { data: rules } = await db
        .from('instagram_comment_rules')
        .select('id, name')
        .eq('account_id', ctx.accountId)
        .in('id', ruleIds)
      for (const rule of rules ?? []) ruleNames.set(rule.id as string, rule.name as string)
    }

    // Intent Capture (#60): which comments got a WhatsApp link, and which
    // of those people went on to message on WhatsApp.
    const pageIds = (data ?? []).slice(0, PAGE).map((r) => r.id as string)
    const linkSent = new Set<string>()
    const onWhatsApp = new Set<string>()
    if (pageIds.length) {
      const { data: handoffs } = await db
        .from('social_handoffs')
        .select('comment_id, whatsapp_contact_id')
        .eq('account_id', ctx.accountId)
        .in('comment_id', pageIds)
      for (const h of handoffs ?? []) {
        linkSent.add(h.comment_id as string)
        if (h.whatsapp_contact_id) onWhatsApp.add(h.comment_id as string)
      }
    }
    const { data: features } = await db
      .from('ai_features')
      .select('intent_capture_enabled')
      .eq('account_id', ctx.accountId)
      .maybeSingle()

    const rows = (data ?? []).slice(0, PAGE).map((r) => {
      return {
        id: r.id as string,
        channel: (r.channel as string) === 'facebook' ? 'facebook' : 'instagram',
        isReply: !!r.parent_id,
        mediaPermalink: (r.media_permalink as string | null) ?? null,
        mediaCaption: (r.media_caption as string | null) ?? null,
        mediaThumb: (r.media_thumb_url as string | null) ?? null,
        mediaType: (r.media_type as string | null) ?? null,
        username: (r.from_username as string | null) ?? null,
        text: r.text as string,
        intent: isCommentIntent(r.intent) ? r.intent : null,
        whatsappLinkSent: linkSent.has(r.id as string),
        onWhatsApp: onWhatsApp.has(r.id as string),
        conversationId: (r.conversation_id as string | null) ?? null,
        publicReply: (r.public_reply_text as string | null) ?? null,
        publicRepliedAt: (r.public_replied_at as string | null) ?? null,
        privateReply: (r.private_reply_text as string | null) ?? null,
        privateRepliedAt: (r.private_replied_at as string | null) ?? null,
        canPrivateReply: !r.private_replied_at && privateReplyOpen(r.created_at as string),
        hidden: !!r.hidden,
        done: !!r.done,
        lastError: (r.last_error as string | null) ?? null,
        ruleName: r.rule_id ? (ruleNames.get(r.rule_id as string) ?? null) : null,
        createdAt: r.created_at as string,
      }
    })
    return NextResponse.json({
      connected,
      instagram: igConnected,
      facebook: fbConnected,
      username: (ig?.username as string | null) ?? null,
      pageName: (fb?.name as string | null) ?? null,
      open: channel ? (openInChannel ?? 0) : open,
      openAll: open,
      total,
      comments: rows,
      intentEnabled: Boolean(features?.intent_capture_enabled),
      nextBefore: (data ?? []).length > PAGE ? rows[rows.length - 1]?.createdAt ?? null : null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
