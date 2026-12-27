// Facebook Messenger channel: server-side storage for Messenger chats.
// The webhook hands each parsed event to processMessengerEvent(), which
// finds or creates the contact and conversation, records the message and
// updates the inbox the same way WhatsApp and Instagram messages do.

import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt } from '@/lib/whatsapp/encryption'
import { reopenClosedConversation } from '@/lib/conversations/reopen'
import { claimFirstInboundMessage } from '@/lib/conversations/first-inbound'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { fetchMessengerUser } from './api'
import { messengerPreview, type MessengerEvent } from './webhook'

export interface MessengerPageRow {
  id: string
  account_id: string
  page_id: string
  name: string | null
  status: 'connected' | 'disconnected'
  /** Decrypted. */
  token: string
  /** Who created contacts and conversations are attributed to. */
  ownerUserId: string
  /** The AI agent may answer Messenger chats. */
  aiReplies: boolean
  /** Flows and automations run on Messenger chats. */
  automations: boolean
}

const isUnique = (e: { code?: string } | null) => e?.code === '23505'

async function hydrate(db: SupabaseClient, row: Record<string, unknown> | null): Promise<MessengerPageRow | null> {
  if (!row) return null
  let token: string
  try {
    token = decrypt(String(row.access_token))
  } catch {
    console.error('[messenger] could not decrypt token for account', row.account_id)
    return null
  }
  let ownerUserId = (row.connected_by as string | null) ?? null
  if (!ownerUserId) {
    const { data } = await db.from('accounts').select('owner_user_id').eq('id', row.account_id as string).maybeSingle()
    ownerUserId = (data?.owner_user_id as string | undefined) ?? null
  }
  if (!ownerUserId) return null
  return {
    id: String(row.id),
    account_id: String(row.account_id),
    page_id: String(row.page_id),
    name: (row.name as string | null) ?? null,
    status: row.status === 'connected' ? 'connected' : 'disconnected',
    token,
    ownerUserId,
    aiReplies: row.ai_replies !== false,
    automations: row.automations !== false,
  }
}

const PAGE_COLUMNS = 'id, account_id, page_id, name, status, access_token, connected_by, ai_replies, automations'

export async function loadPageByPageId(db: SupabaseClient, pageId: string): Promise<MessengerPageRow | null> {
  const { data } = await db.from('messenger_pages').select(PAGE_COLUMNS).eq('page_id', pageId).maybeSingle()
  return hydrate(db, data)
}

export async function loadPageForWorkspace(db: SupabaseClient, accountId: string): Promise<MessengerPageRow | null> {
  const { data } = await db.from('messenger_pages').select(PAGE_COLUMNS).eq('account_id', accountId).maybeSingle()
  return hydrate(db, data)
}

export async function findOrCreateContact(
  db: SupabaseClient,
  page: MessengerPageRow,
  psid: string
): Promise<{ id: string; created: boolean } | null> {
  const find = async () => {
    const { data } = await db
      .from('contacts')
      .select('id')
      .eq('account_id', page.account_id)
      .eq('messenger_id', psid)
      .maybeSingle()
    return (data?.id as string | undefined) ?? null
  }
  const existing = await find()
  if (existing) return { id: existing, created: false }

  const profile = await fetchMessengerUser(page.token, psid)
  const name = profile?.name || 'Messenger user'
  const { data, error } = await db
    .from('contacts')
    .insert({
      account_id: page.account_id,
      user_id: page.ownerUserId,
      // Messenger senders have no phone number. The phone uniqueness
      // index skips blank numbers (same as Instagram senders).
      phone: '',
      name,
      messenger_id: psid,
      avatar_url: profile?.profilePic ?? null,
      lead_source: 'Messenger',
    })
    .select('id')
    .single()
  if (error) {
    if (isUnique(error)) {
      const raced = await find()
      if (raced) return { id: raced, created: false }
    }
    console.error('[messenger] contact insert failed:', error.message)
    return null
  }
  return { id: data.id as string, created: true }
}

type ConversationRow = { id: string; status: string | null; assigned_agent_id: string | null; first_inbound_at: string | null }

export async function findOrCreateConversation(
  db: SupabaseClient,
  page: MessengerPageRow,
  contactId: string
): Promise<{ conversation: ConversationRow; created: boolean } | null> {
  const find = async () => {
    const { data } = await db
      .from('conversations')
      .select('id, status, assigned_agent_id, first_inbound_at')
      .eq('account_id', page.account_id)
      .eq('contact_id', contactId)
      .order('created_at', { ascending: true })
      .limit(1)
    return (data?.[0] as ConversationRow | undefined) ?? null
  }
  const existing = await find()
  if (existing) return { conversation: existing, created: false }
  const { data, error } = await db
    .from('conversations')
    .insert({ account_id: page.account_id, user_id: page.ownerUserId, contact_id: contactId, channel: 'messenger' })
    .select('id, status, assigned_agent_id, first_inbound_at')
    .single()
  if (error) {
    if (isUnique(error)) {
      const raced = await find()
      if (raced) return { conversation: raced, created: false }
    }
    console.error('[messenger] conversation insert failed:', error.message)
    return null
  }
  return { conversation: data as ConversationRow, created: true }
}

export type MessengerProcessResult = 'stored' | 'duplicate' | 'skipped'

/** A newly stored customer message, for flows, automations and the AI agent. */
export interface MessengerInbound {
  contactId: string
  contactCreated: boolean
  conversationId: string
  firstInbound: boolean
  text: string
  replyId: string | null
  mid: string
}

export interface MessengerProcessOutcome {
  result: MessengerProcessResult
  inbound?: MessengerInbound
}

/** Store one Messenger message event. Safe to call twice for the same message. */
export async function processMessengerEvent(db: SupabaseClient, page: MessengerPageRow, ev: MessengerEvent): Promise<MessengerProcessOutcome> {
  const contact = await findOrCreateContact(db, page, ev.customerId)
  if (!contact) return { result: 'skipped' }
  const conv = await findOrCreateConversation(db, page, contact.id)
  if (!conv) return { result: 'skipped' }
  const conversation = conv.conversation

  if (conv.created) {
    await dispatchWebhookEvent(db, page.account_id, 'conversation.created', {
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
    console.error('[messenger] message insert failed:', error.message)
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

  const preview = messengerPreview(ev)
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
  if (bumpError) console.error('[messenger] conversation bump failed:', bumpError.message)
  await reopenClosedConversation(db, conversation)

  if (!conversation.assigned_agent_id) {
    const { error: routeError } = await db.rpc('auto_assign_conversation', { p_conversation_id: conversation.id })
    if (routeError) console.error('[messenger] auto-assign failed:', routeError.message)
  }

  await dispatchWebhookEvent(db, page.account_id, 'message.received', {
    conversation_id: conversation.id,
    contact_id: contact.id,
    whatsapp_message_id: ev.mid,
    channel: 'messenger',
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

export async function logMessengerActivity(
  db: SupabaseClient,
  row: { accountId: string; actorUserId: string | null; action: string; pageName: string | null }
): Promise<void> {
  const { error } = await db.from('activity_log').insert({
    account_id: row.accountId,
    actor_user_id: row.actorUserId,
    action: row.action,
    entity_type: 'messenger',
    entity_label: row.pageName,
    details: {},
  })
  if (error) console.error('[messenger] activity log failed:', error.message)
}
