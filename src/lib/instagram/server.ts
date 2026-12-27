// Instagram channel (roadmap #35): server-side storage for Instagram
// DMs. The webhook hands each parsed event to processIgEvent(), which
// finds or creates the contact and conversation, records the message
// and updates the inbox the same way WhatsApp messages do.

import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt } from '@/lib/whatsapp/encryption'
import { reopenClosedConversation } from '@/lib/conversations/reopen'
import { claimFirstInboundMessage } from '@/lib/conversations/first-inbound'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { fetchIgUser, rememberIgAccount } from './api'
import { previewText, type IgMessageEvent } from './webhook'

export interface IgAccountRow {
  id: string
  account_id: string
  ig_user_id: string
  username: string | null
  status: 'connected' | 'disconnected'
  /** Decrypted. */
  token: string
  /** Who created contacts and conversations are attributed to. */
  ownerUserId: string
  /** The AI agent may answer Instagram DMs (migration 101). */
  aiReplies: boolean
  /** Flows and automations run on Instagram DMs (migration 101). */
  automations: boolean
}

const isUnique = (e: { code?: string } | null) => e?.code === '23505'

async function hydrate(db: SupabaseClient, row: Record<string, unknown> | null): Promise<IgAccountRow | null> {
  if (!row) return null
  let token: string
  try {
    token = decrypt(String(row.access_token))
  } catch {
    console.error('[instagram] could not decrypt token for account', row.account_id)
    return null
  }
  let ownerUserId = (row.connected_by as string | null) ?? null
  if (!ownerUserId) {
    const { data } = await db.from('accounts').select('owner_user_id').eq('id', row.account_id as string).maybeSingle()
    ownerUserId = (data?.owner_user_id as string | undefined) ?? null
  }
  if (!ownerUserId) return null
  rememberIgAccount(token, String(row.ig_user_id))
  return {
    id: String(row.id),
    account_id: String(row.account_id),
    ig_user_id: String(row.ig_user_id),
    username: (row.username as string | null) ?? null,
    status: row.status === 'connected' ? 'connected' : 'disconnected',
    token,
    ownerUserId,
    aiReplies: row.ai_replies !== false,
    automations: row.automations !== false,
  }
}

const IG_COLUMNS = 'id, account_id, ig_user_id, username, status, access_token, connected_by, ai_replies, automations'

export async function loadIgAccountByIgId(db: SupabaseClient, igUserId: string): Promise<IgAccountRow | null> {
  const { data } = await db.from('instagram_accounts').select(IG_COLUMNS).eq('ig_user_id', igUserId).maybeSingle()
  return hydrate(db, data)
}

export async function loadIgAccountForWorkspace(db: SupabaseClient, accountId: string): Promise<IgAccountRow | null> {
  const { data } = await db.from('instagram_accounts').select(IG_COLUMNS).eq('account_id', accountId).maybeSingle()
  return hydrate(db, data)
}

export async function findOrCreateContact(
  db: SupabaseClient,
  ig: IgAccountRow,
  igsid: string
): Promise<{ id: string; created: boolean } | null> {
  const find = async () => {
    const { data } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', ig.account_id)
      .eq('instagram_id', igsid)
      .maybeSingle()
    return (data?.id as string | undefined) ?? null
  }
  const existing = await find()
  if (existing) return { id: existing, created: false }

  const profile = await fetchIgUser(ig.token, igsid)
  const name = profile?.name || (profile?.username ? `@${profile.username}` : 'Instagram user')
  const { data, error } = await db
    .from('contacts')
    .insert({
      account_id: ig.account_id,
      user_id: ig.ownerUserId,
      // Instagram senders have no phone number. The phone uniqueness
      // index skips blank numbers (same as WhatsApp username-only senders).
      phone: '',
      name,
      instagram_id: igsid,
      instagram_username: profile?.username ?? null,
      avatar_url: profile?.profilePic ?? null,
      lead_source: 'Instagram',
    })
    .select('id')
    .single()
  if (error) {
    if (isUnique(error)) {
      const raced = await find()
      if (raced) return { id: raced, created: false }
    }
    // Some workspaces predate lead_source; retry without the optional columns.
    if (/lead_source|avatar_url/.test(error.message)) {
      const retry = await db
        .from('contacts')
        .insert({
          account_id: ig.account_id,
          user_id: ig.ownerUserId,
          phone: '',
          name,
          instagram_id: igsid,
          instagram_username: profile?.username ?? null,
        })
        .select('id')
        .single()
      if (!retry.error && retry.data) return { id: retry.data.id as string, created: true }
    }
    console.error('[instagram] contact insert failed:', error.message)
    return null
  }
  return { id: data.id as string, created: true }
}

type ConversationRow = { id: string; status: string | null; assigned_agent_id: string | null; first_inbound_at: string | null }

export async function findOrCreateConversation(
  db: SupabaseClient,
  ig: IgAccountRow,
  contactId: string
): Promise<{ conversation: ConversationRow; created: boolean } | null> {
  const find = async () => {
    const { data } = await db
      .from('conversations')
      .select('id, status, assigned_agent_id, first_inbound_at')
      .eq('account_id', ig.account_id)
      .eq('contact_id', contactId)
      .order('created_at', { ascending: true })
      .limit(1)
    return (data?.[0] as ConversationRow | undefined) ?? null
  }
  const existing = await find()
  if (existing) return { conversation: existing, created: false }
  const { data, error } = await db
    .from('conversations')
    .insert({ account_id: ig.account_id, user_id: ig.ownerUserId, contact_id: contactId, channel: 'instagram' })
    .select('id, status, assigned_agent_id, first_inbound_at')
    .single()
  if (error) {
    if (isUnique(error)) {
      const raced = await find()
      if (raced) return { conversation: raced, created: false }
    }
    console.error('[instagram] conversation insert failed:', error.message)
    return null
  }
  return { conversation: data as ConversationRow, created: true }
}

export type IgProcessResult = 'stored' | 'duplicate' | 'skipped'

/** A newly stored customer message, for flows, automations and the AI agent. */
export interface IgInbound {
  contactId: string
  contactCreated: boolean
  conversationId: string
  firstInbound: boolean
  text: string
  replyId: string | null
  mid: string
}

export interface IgProcessOutcome {
  result: IgProcessResult
  inbound?: IgInbound
}

/** Store one Instagram message event. Safe to call twice for the same message. */
export async function processIgEvent(db: SupabaseClient, ig: IgAccountRow, ev: IgMessageEvent): Promise<IgProcessOutcome> {
  const contact = await findOrCreateContact(db, ig, ev.customerId)
  if (!contact) return { result: 'skipped' }
  const conv = await findOrCreateConversation(db, ig, contact.id)
  if (!conv) return { result: 'skipped' }
  const conversation = conv.conversation

  if (conv.created) {
    await dispatchWebhookEvent(db, ig.account_id, 'conversation.created', {
      conversation_id: conversation.id,
      contact_id: contact.id,
    })
  }

  // An echo of a message Metawox sent is already stored (same message id).
  const first = ev.attachments[0]
  const contentType = ev.text ? 'text' : (first?.type ?? 'text')
  let replyTo: string | null = null
  if (ev.replyToMid) {
    const { data } = await db
      .from('messages')
      .select('id')
      .eq('conversation_id', conversation.id)
      .eq('message_id', ev.replyToMid)
      .maybeSingle()
    replyTo = (data?.id as string | undefined) ?? null
  }

  const { data: inserted, error } = await db
    .from('messages')
    .upsert(
      {
        conversation_id: conversation.id,
        sender_type: ev.isEcho ? 'agent' : 'customer',
        content_type: contentType,
        content_text: ev.text,
        media_url: ev.text ? null : (first?.url ?? null),
        message_id: ev.mid,
        status: ev.isEcho ? 'sent' : 'delivered',
        created_at: ev.sentAt,
        reply_to_message_id: replyTo,
        interactive_reply_id: ev.isEcho ? null : ev.quickReplyPayload,
      },
      { onConflict: 'conversation_id,message_id', ignoreDuplicates: true }
    )
    .select('id')
  if (error) {
    console.error('[instagram] message insert failed:', error.message)
    return { result: 'skipped' }
  }
  if (!inserted || inserted.length === 0) return { result: 'duplicate' }

  // Extra attachments arrive as further rows so each shows in the thread.
  for (const [i, a] of ev.attachments.entries()) {
    if (i === 0 && !ev.text) continue
    await db.from('messages').upsert(
      {
        conversation_id: conversation.id,
        sender_type: ev.isEcho ? 'agent' : 'customer',
        content_type: a.type,
        media_url: a.url,
        message_id: `${ev.mid}:${i}`,
        status: ev.isEcho ? 'sent' : 'delivered',
        created_at: ev.sentAt,
      },
      { onConflict: 'conversation_id,message_id', ignoreDuplicates: true }
    )
  }

  const preview = previewText(ev)
  if (ev.isEcho) {
    await db
      .from('conversations')
      .update({ last_message_text: preview, last_message_at: ev.sentAt })
      .eq('id', conversation.id)
    return { result: 'stored' }
  }

  const firstInbound = await claimFirstInboundMessage(db, conversation, ev.sentAt)
  const { error: bumpError } = await db.rpc('bump_conversation_on_inbound', {
    p_conversation_id: conversation.id,
    p_last_message_text: preview,
  })
  if (bumpError) console.error('[instagram] conversation bump failed:', bumpError.message)
  await reopenClosedConversation(db, conversation)

  if (!conversation.assigned_agent_id) {
    const { error: routeError } = await db.rpc('auto_assign_conversation', { p_conversation_id: conversation.id })
    if (routeError) console.error('[instagram] auto-assign failed:', routeError.message)
  }

  await dispatchWebhookEvent(db, ig.account_id, 'message.received', {
    conversation_id: conversation.id,
    contact_id: contact.id,
    whatsapp_message_id: ev.mid,
    channel: 'instagram',
    content_type: contentType,
    text: ev.text,
  })
  return {
    result: 'stored',
    inbound: {
      contactId: contact.id,
      contactCreated: contact.created,
      conversationId: conversation.id,
      firstInbound,
      text: ev.text ?? '',
      replyId: ev.quickReplyPayload,
      mid: ev.mid,
    },
  }
}

export async function logInstagramActivity(
  db: SupabaseClient,
  row: { accountId: string; actorUserId: string | null; action: string; username: string | null }
): Promise<void> {
  const { error } = await db.from('activity_log').insert({
    account_id: row.accountId,
    actor_user_id: row.actorUserId,
    action: row.action,
    entity_type: 'instagram',
    entity_label: row.username,
    details: {},
  })
  if (error) console.error('[instagram] activity log failed:', error.message)
}
