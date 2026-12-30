// Facebook Messenger channel, part 3: storing comments on the Page's
// Facebook posts and replying to them, by hand or with auto-reply rules.
// Same tables and rules as Instagram comments, with channel 'facebook'.

import type { SupabaseClient } from '@supabase/supabase-js'

import type { CommentRow } from '@/lib/instagram/comments'
import { privateReplyOpen } from '@/lib/instagram/comments-api'
import { matchCommentRule, type IgCommentRule } from '@/lib/instagram/webhook'
import { fillReplyLink, loadIntentSettings, tagCommentIntent } from '@/lib/intent/server'
import { explainFbPageError, explainMessengerError } from './api'
import { fetchFbPost, replyToFbComment, sendFbPrivateReply } from './comments-api'
import { fillFbReply, type FbCommentEvent } from './feed'
import { findOrCreateContact, findOrCreateConversation, type MessengerPageRow } from './server'

interface RuleRow extends IgCommentRule {
  name: string
  public_reply: string | null
  private_reply: string | null
  times_used: number
}

const COMMENT_COLUMNS =
  'id, account_id, comment_id, from_id, from_username, text, contact_id, conversation_id, public_replied_at, private_replied_at, created_at'

/** Post details, from an earlier comment on the same post when we have one. */
async function postDetails(db: SupabaseClient, page: MessengerPageRow, postId: string | null) {
  const none = { media_permalink: null, media_caption: null, media_thumb_url: null }
  if (!postId) return none
  const { data } = await db
    .from('instagram_comments')
    .select('media_permalink, media_caption, media_thumb_url')
    .eq('account_id', page.account_id)
    .eq('channel', 'facebook')
    .eq('media_id', postId)
    .not('media_permalink', 'is', null)
    .limit(1)
  if (data?.[0]) return data[0] as typeof none
  const p = await fetchFbPost(page.token, postId)
  return { media_permalink: p?.permalink ?? null, media_caption: p?.message ?? null, media_thumb_url: p?.thumbUrl ?? null }
}

/**
 * The private reply: a Messenger message that lands in the commenter's
 * Messenger conversation (created if needed), linked to the comment.
 */
export async function fbPrivateReply(
  db: SupabaseClient,
  page: MessengerPageRow,
  comment: CommentRow,
  text: string,
  opts: { userId: string | null; bot: boolean }
): Promise<{ ok: true; conversationId: string | null } | { ok: false; error: string }> {
  if (comment.private_replied_at) return { ok: false, error: 'Facebook allows one private reply per comment, and it was already sent.' }
  if (!privateReplyOpen(comment.created_at)) return { ok: false, error: 'Private replies can only be sent within 7 days of the comment.' }
  const body = text.trim()
  if (!body) return { ok: false, error: 'Write a message first.' }

  let sent: { recipientId: string | null; messageId: string }
  try {
    sent = await sendFbPrivateReply(page.token, comment.comment_id, body)
  } catch (err) {
    const message = explainMessengerError(err)
    await db.from('instagram_comments').update({ last_error: message.slice(0, 300) }).eq('id', comment.id)
    return { ok: false, error: message }
  }

  // The private reply's recipient id is the commenter's Messenger id.
  const psid = sent.recipientId
  const contact = comment.contact_id ? { id: comment.contact_id, created: false } : psid ? await findOrCreateContact(db, page, psid) : null
  let conversationId: string | null = comment.conversation_id
  if (contact && !conversationId) {
    const conv = await findOrCreateConversation(db, page, contact.id)
    conversationId = conv?.conversation.id ?? null
  }
  if (conversationId && sent.messageId) {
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
export async function fbPublicReply(
  db: SupabaseClient,
  page: MessengerPageRow,
  comment: CommentRow,
  text: string,
  userId: string | null
): Promise<{ ok: true } | { ok: false; error: string }> {
  const body = text.trim()
  if (!body) return { ok: false, error: 'Write a reply first.' }
  try {
    const replyId = await replyToFbComment(page.token, comment.comment_id, body)
    await db
      .from('instagram_comments')
      .update({ public_reply_text: body, public_reply_id: replyId || null, public_replied_at: new Date().toISOString(), replied_by: userId, last_error: null })
      .eq('id', comment.id)
    return { ok: true }
  } catch (err) {
    const message = explainFbPageError(err, 'manage')
    await db.from('instagram_comments').update({ last_error: message.slice(0, 300) }).eq('id', comment.id)
    return { ok: false, error: message }
  }
}

/** Store a new Facebook comment and run the first matching auto-reply rule. */
export async function processFbComment(
  db: SupabaseClient,
  page: MessengerPageRow,
  ev: FbCommentEvent
): Promise<'stored' | 'duplicate' | 'skipped'> {
  const post = await postDetails(db, page, ev.postId)
  const { data: inserted, error } = await db
    .from('instagram_comments')
    .upsert(
      {
        account_id: page.account_id,
        channel: 'facebook',
        comment_id: ev.commentId,
        parent_id: ev.parentId,
        media_id: ev.postId,
        media_type: 'POST',
        ...post,
        from_id: ev.fromId,
        from_username: ev.fromName,
        text: ev.text.slice(0, 2200),
        created_at: ev.sentAt,
      },
      { onConflict: 'comment_id', ignoreDuplicates: true }
    )
    .select(COMMENT_COLUMNS)
  if (error) {
    console.error('[messenger] comment insert failed:', error.message)
    return 'skipped'
  }
  const comment = inserted?.[0] as CommentRow | undefined
  if (!comment) return 'duplicate'

  // Intent Capture (#60): the AI tags what the person wants, when it's on.
  const intent = await tagCommentIntent(
    db,
    page.account_id,
    { id: comment.id, text: ev.text, caption: post.media_caption },
    await loadIntentSettings(db, page.account_id)
  )

  // Auto-replies answer top-level comments only, so a thread never loops.
  if (!page.automations || ev.parentId) return 'stored'
  const { data: rules } = await db
    .from('instagram_comment_rules')
    .select('id, name, keywords, media_id, is_active, match_type, intents, public_reply, private_reply, times_used')
    .eq('account_id', page.account_id)
    .eq('channel', 'facebook')
    .eq('is_active', true)
    .order('created_at', { ascending: true })
  const rule = matchCommentRule((rules ?? []) as RuleRow[], { text: ev.text, mediaId: ev.postId, intent })
  if (!rule) return 'stored'

  const fill = (template: string) => fillReplyLink(db, page.account_id, comment.id, fillFbReply(template, ev.fromName))
  let replied = false
  if (rule.public_reply) {
    const r = await fbPublicReply(db, page, comment, await fill(rule.public_reply), null)
    replied = replied || r.ok
  }
  if (rule.private_reply) {
    const r = await fbPrivateReply(db, page, comment, await fill(rule.private_reply), { userId: null, bot: true })
    replied = replied || r.ok
  }
  await db.from('instagram_comments').update({ rule_id: rule.id, done: replied }).eq('id', comment.id)
  if (replied) {
    await db.from('instagram_comment_rules').update({ times_used: (rule.times_used ?? 0) + 1 }).eq('id', rule.id)
  }
  return 'stored'
}
