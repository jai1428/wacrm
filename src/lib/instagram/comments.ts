// Instagram channel (roadmap #35, phase 3): storing comments and
// replying to them, by hand or with auto-reply rules.

import type { SupabaseClient } from '@supabase/supabase-js'

import { fillReplyLink, loadIntentSettings, tagCommentIntent } from '@/lib/intent/server'
import { explainIgError } from './api'
import { fetchMedia, privateReplyOpen, replyToComment, sendPrivateReply } from './comments-api'
import { findOrCreateContact, findOrCreateConversation, type IgAccountRow } from './server'
import { fillCommentReply, matchCommentRule, type IgCommentEvent, type IgCommentRule } from './webhook'

export interface CommentRow {
  id: string
  account_id: string
  comment_id: string
  from_id: string
  from_username: string | null
  text: string
  contact_id: string | null
  conversation_id: string | null
  public_replied_at: string | null
  private_replied_at: string | null
  created_at: string
  /** 'instagram' or 'facebook' (migration 107). */
  channel?: string
}

interface RuleRow extends IgCommentRule {
  name: string
  public_reply: string | null
  private_reply: string | null
  times_used: number
}

/** Post details, from an earlier comment on the same post when we have one. */
async function mediaDetails(db: SupabaseClient, ig: IgAccountRow, mediaId: string | null) {
  if (!mediaId) return { media_permalink: null, media_caption: null, media_thumb_url: null }
  const { data } = await db
    .from('instagram_comments')
    .select('media_permalink, media_caption, media_thumb_url')
    .eq('account_id', ig.account_id)
    .eq('channel', 'instagram')
    .eq('media_id', mediaId)
    .not('media_permalink', 'is', null)
    .limit(1)
  if (data?.[0]) return data[0] as { media_permalink: string | null; media_caption: string | null; media_thumb_url: string | null }
  const m = await fetchMedia(ig.token, mediaId)
  return { media_permalink: m?.permalink ?? null, media_caption: m?.caption ?? null, media_thumb_url: m?.thumbUrl ?? null }
}

/**
 * Send the private reply for a comment: the DM lands in the commenter's
 * Instagram conversation (created if needed), and the comment is linked
 * to it.
 */
export async function privateReply(
  db: SupabaseClient,
  ig: IgAccountRow,
  comment: CommentRow,
  text: string,
  opts: { userId: string | null; bot: boolean }
): Promise<{ ok: true; conversationId: string | null } | { ok: false; error: string }> {
  if (comment.private_replied_at) return { ok: false, error: 'Instagram allows one private reply per comment, and it was already sent.' }
  if (!privateReplyOpen(comment.created_at)) return { ok: false, error: 'Private replies can only be sent within 7 days of the comment.' }
  const body = text.trim()
  if (!body) return { ok: false, error: 'Write a message first.' }

  let sent: { recipientId: string | null; messageId: string }
  try {
    sent = await sendPrivateReply(ig.token, comment.comment_id, body)
  } catch (err) {
    const message = explainIgError(err)
    await db.from('instagram_comments').update({ last_error: message.slice(0, 300) }).eq('id', comment.id)
    return { ok: false, error: message }
  }

  const igsid = sent.recipientId ?? comment.from_id
  const contact = comment.contact_id ? { id: comment.contact_id, created: false } : await findOrCreateContact(db, ig, igsid)
  let conversationId: string | null = comment.conversation_id
  if (contact && !conversationId) {
    const conv = await findOrCreateConversation(db, ig, contact.id)
    conversationId = conv?.conversation.id ?? null
  }
  if (conversationId && sent.messageId) {
    // Saved under Instagram's id so its echo isn't shown twice.
    const row = {
      conversation_id: conversationId,
      sender_type: opts.bot ? 'bot' : 'agent',
      sender_id: opts.bot ? null : opts.userId,
      content_type: 'text',
      content_text: body,
      message_id: sent.messageId,
      status: 'sent',
    }
    const { error } = await db.from('messages').insert(row)
    if (error?.code === '23505') {
      await db
        .from('messages')
        .update({ sender_type: row.sender_type, sender_id: row.sender_id })
        .eq('conversation_id', conversationId)
        .eq('message_id', sent.messageId)
    }
    const now = new Date().toISOString()
    await db.from('conversations').update({ last_message_text: body, last_message_at: now, updated_at: now }).eq('id', conversationId)
  }
  await db
    .from('instagram_comments')
    .update({
      private_reply_text: body,
      private_replied_at: new Date().toISOString(),
      contact_id: contact?.id ?? comment.contact_id,
      conversation_id: conversationId,
      replied_by: opts.userId,
      last_error: null,
    })
    .eq('id', comment.id)
  return { ok: true, conversationId }
}

/** Reply publicly under the comment. */
export async function publicReply(
  db: SupabaseClient,
  ig: IgAccountRow,
  comment: CommentRow,
  text: string,
  userId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = text.trim()
  if (!body) return { ok: false, error: 'Write a reply first.' }
  try {
    const replyId = await replyToComment(ig.token, comment.comment_id, body)
    await db
      .from('instagram_comments')
      .update({ public_reply_text: body, public_reply_id: replyId || null, public_replied_at: new Date().toISOString(), replied_by: userId, last_error: null })
      .eq('id', comment.id)
    return { ok: true }
  } catch (err) {
    const message = explainIgError(err)
    await db.from('instagram_comments').update({ last_error: message.slice(0, 300) }).eq('id', comment.id)
    return { ok: false, error: message }
  }
}

const COMMENT_COLUMNS =
  'id, account_id, comment_id, from_id, from_username, text, contact_id, conversation_id, public_replied_at, private_replied_at, created_at'

/** Store a new comment and run the first matching auto-reply rule. */
export async function processIgComment(db: SupabaseClient, ig: IgAccountRow, ev: IgCommentEvent): Promise<'stored' | 'duplicate' | 'skipped'> {
  const { data: existingContact } = await db
    .from('contacts')
    .select('id')
    .eq('account_id', ig.account_id)
    .eq('instagram_id', ev.fromId)
    .maybeSingle()
  let conversationId: string | null = null
  if (existingContact) {
    const { data: conv } = await db
      .from('conversations')
      .select('id')
      .eq('account_id', ig.account_id)
      .eq('contact_id', existingContact.id)
      .order('created_at', { ascending: true })
      .limit(1)
    conversationId = (conv?.[0]?.id as string | undefined) ?? null
  }

  const media = await mediaDetails(db, ig, ev.mediaId)
  const { data: inserted, error } = await db
    .from('instagram_comments')
    .upsert(
      {
        account_id: ig.account_id,
        comment_id: ev.commentId,
        parent_id: ev.parentId,
        media_id: ev.mediaId,
        media_type: ev.mediaType,
        ...media,
        from_id: ev.fromId,
        from_username: ev.fromUsername,
        text: ev.text.slice(0, 2200),
        contact_id: (existingContact?.id as string | undefined) ?? null,
        conversation_id: conversationId,
        created_at: ev.sentAt,
      },
      { onConflict: 'comment_id', ignoreDuplicates: true }
    )
    .select(COMMENT_COLUMNS)
  if (error) {
    console.error('[instagram] comment insert failed:', error.message)
    return 'skipped'
  }
  const comment = inserted?.[0] as CommentRow | undefined
  if (!comment) return 'duplicate'

  // Intent Capture (#60): the AI tags what the person wants, when it's on.
  const intent = await tagCommentIntent(
    db,
    ig.account_id,
    { id: comment.id, text: ev.text, caption: media.media_caption },
    await loadIntentSettings(db, ig.account_id)
  )

  // Auto-replies answer top-level comments only, so a thread of replies
  // never turns into a loop.
  if (!ig.automations || ev.parentId) return 'stored'
  const { data: rules } = await db
    .from('instagram_comment_rules')
    .select('id, name, keywords, media_id, is_active, match_type, intents, public_reply, private_reply, times_used')
    .eq('account_id', ig.account_id)
    .eq('channel', 'instagram')
    .eq('is_active', true)
    .order('created_at', { ascending: true })
  const rule = matchCommentRule((rules ?? []) as RuleRow[], { text: ev.text, mediaId: ev.mediaId, intent })
  if (!rule) return 'stored'

  const fill = (template: string) => fillReplyLink(db, ig.account_id, comment.id, fillCommentReply(template, ev.fromUsername))
  let replied = false
  if (rule.public_reply) {
    const r = await publicReply(db, ig, comment, await fill(rule.public_reply), null)
    replied = replied || r.ok
  }
  if (rule.private_reply) {
    const r = await privateReply(db, ig, comment, await fill(rule.private_reply), { userId: null, bot: true })
    replied = replied || r.ok
  }
  await db.from('instagram_comments').update({ rule_id: rule.id, done: replied }).eq('id', comment.id)
  if (replied) {
    await db.from('instagram_comment_rules').update({ times_used: (rule.times_used ?? 0) + 1 }).eq('id', rule.id)
  }
  return 'stored'
}

export async function loadComment(db: SupabaseClient, accountId: string, id: string): Promise<CommentRow | null> {
  const { data } = await db
    .from('instagram_comments')
    .select(`${COMMENT_COLUMNS}, channel`)
    .eq('id', id)
    .eq('account_id', accountId)
    .maybeSingle()
  return (data as CommentRow | null) ?? null
}
