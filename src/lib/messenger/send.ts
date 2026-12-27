// Facebook Messenger channel: send a reply in a Messenger
// conversation. Called by the shared send core, so the inbox, the public
// API and anything else that sends through sendMessageToConversation
// reaches Messenger conversations the right way.

import type { SupabaseClient } from '@supabase/supabase-js'

import { supabaseAdmin } from '@/lib/flows/admin-client'
import { SendMessageError, type SendMessageParams, type SendMessageResult } from '@/lib/whatsapp/send-message'
import { MESSENGER_TEXT_MAX, explainMessengerError, sendMessengerMessage, type MessengerOutgoing } from './api'
import { loadPageForWorkspace } from './server'

const FB_KINDS: Record<string, 'image' | 'video' | 'audio' | 'file'> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  document: 'file',
}

/** Message types Messenger can carry here. Templates and buttons are WhatsApp only. */
export function messengerSupports(messageType: string): boolean {
  return messageType === 'text' || messageType in FB_KINDS
}

interface MessengerConversation {
  id: string
  contact: { id: string; messenger_id?: string | null } | null
}

export async function sendMessengerInConversation(
  db: SupabaseClient,
  accountId: string,
  conversation: MessengerConversation,
  params: SendMessageParams
): Promise<SendMessageResult> {
  const { messageType, contentText, mediaUrl, senderId, replyToMessageId } = params
  if (!messengerSupports(messageType)) {
    throw new SendMessageError(
      'messenger_unsupported',
      'Messenger conversations take text, photos, videos, voice notes and files. Templates and buttons are for WhatsApp only.',
      400
    )
  }
  const text = (contentText ?? '').trim()
  if (text.length > MESSENGER_TEXT_MAX) {
    throw new SendMessageError('bad_request', 'Messenger messages are limited to 2,000 characters. Shorten the message.', 400)
  }
  const psid = conversation.contact?.messenger_id
  if (!psid) throw new SendMessageError('bad_request', 'This contact has no Messenger account.', 400)

  const page = await loadPageForWorkspace(supabaseAdmin(), accountId)
  if (!page || page.status !== 'connected') {
    throw new SendMessageError(
      'messenger_not_connected',
      'Messenger is not connected. Connect a Facebook Page in Settings → Messenger.',
      400
    )
  }

  // Messenger media messages carry no caption: send the file, then the text.
  const outgoing: MessengerOutgoing[] = []
  if (messageType === 'text') {
    if (!text) throw new SendMessageError('bad_request', 'Message text is required', 400)
    outgoing.push({ kind: 'text', text })
  } else {
    outgoing.push({ kind: FB_KINDS[messageType], url: mediaUrl! })
    if (text) outgoing.push({ kind: 'text', text })
  }

  let firstRow: { id: string; mid: string } | null = null
  for (const [i, out] of outgoing.entries()) {
    let mid: string
    try {
      mid = await sendMessengerMessage(page.token, psid, out)
    } catch (err) {
      if (i === 0) throw new SendMessageError('messenger_error', explainMessengerError(err), 502)
      console.error('[messenger] caption send failed:', err instanceof Error ? err.message : err)
      break
    }
    const row = {
      conversation_id: conversation.id,
      sender_type: 'agent',
      sender_id: senderId ?? null,
      content_type: out.kind === 'text' ? 'text' : messageType,
      content_text: out.kind === 'text' ? out.text : null,
      media_url: out.kind === 'text' ? null : out.url,
      message_id: mid,
      status: 'sent',
      reply_to_message_id: i === 0 ? (replyToMessageId ?? null) : null,
    }
    const { data, error } = await db.from('messages').insert(row).select('id').single()
    let id = data?.id as string | undefined
    if (error) {
      // Messenger's echo of this message can land first; claim that row.
      if (error.code === '23505') {
        const { data: echoed } = await db
          .from('messages')
          .update({ sender_id: senderId ?? null })
          .eq('conversation_id', conversation.id)
          .eq('message_id', mid)
          .select('id')
          .maybeSingle()
        id = echoed?.id as string | undefined
      } else {
        console.error('[messenger] saving sent message failed:', error.message)
      }
    }
    if (!id) {
      throw new SendMessageError('db_error', 'Sent to Messenger but failed to save the message', 500)
    }
    if (!firstRow) firstRow = { id, mid }
  }

  const now = new Date().toISOString()
  await db
    .from('conversations')
    .update({ last_message_text: text || `[${messageType}]`, last_message_at: now, updated_at: now })
    .eq('id', conversation.id)

  return { messageId: firstRow!.id, whatsappMessageId: firstRow!.mid }
}
