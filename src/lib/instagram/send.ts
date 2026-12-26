// Instagram channel (roadmap #35): send a reply in an Instagram
// conversation. Called by the shared send core, so the inbox, the public
// API and anything else that sends through sendMessageToConversation
// reaches Instagram conversations the right way.

import type { SupabaseClient } from '@supabase/supabase-js'

import { supabaseAdmin } from '@/lib/flows/admin-client'
import { SendMessageError, type SendMessageParams, type SendMessageResult } from '@/lib/whatsapp/send-message'
import { explainIgError, sendIgMessage, type IgOutgoing } from './api'
import { loadIgAccountForWorkspace } from './server'
import { fitsInstagramText } from './webhook'

const IG_KINDS: Record<string, 'image' | 'video' | 'audio' | 'file'> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  document: 'file',
}

/** Message types Instagram can carry. Templates and buttons are WhatsApp only. */
export function instagramSupports(messageType: string): boolean {
  return messageType === 'text' || messageType in IG_KINDS
}

interface IgConversation {
  id: string
  contact: { id: string; instagram_id: string | null } | null
}

export async function sendInstagramInConversation(
  db: SupabaseClient,
  accountId: string,
  conversation: IgConversation,
  params: SendMessageParams
): Promise<SendMessageResult> {
  const { messageType, contentText, mediaUrl, senderId, replyToMessageId } = params
  if (!instagramSupports(messageType)) {
    throw new SendMessageError(
      'instagram_unsupported',
      'Instagram conversations take text, photos, videos, voice notes and files. Templates and buttons are for WhatsApp only.',
      400
    )
  }
  const text = (contentText ?? '').trim()
  if (text && !fitsInstagramText(text)) {
    throw new SendMessageError('bad_request', 'Instagram messages are limited to 1,000 bytes. Shorten the message.', 400)
  }
  const igsid = conversation.contact?.instagram_id
  if (!igsid) throw new SendMessageError('bad_request', 'This contact has no Instagram account.', 400)

  const ig = await loadIgAccountForWorkspace(supabaseAdmin(), accountId)
  if (!ig || ig.status !== 'connected') {
    throw new SendMessageError(
      'instagram_not_connected',
      'Instagram is not connected. Connect it in Settings → Instagram.',
      400
    )
  }

  // Instagram media messages carry no caption: send the file, then the text.
  const outgoing: IgOutgoing[] = []
  if (messageType === 'text') {
    if (!text) throw new SendMessageError('bad_request', 'Message text is required', 400)
    outgoing.push({ kind: 'text', text })
  } else {
    outgoing.push({ kind: IG_KINDS[messageType], url: mediaUrl! })
    if (text) outgoing.push({ kind: 'text', text })
  }

  let firstRow: { id: string; mid: string } | null = null
  for (const [i, out] of outgoing.entries()) {
    let mid: string
    try {
      mid = await sendIgMessage(ig.token, igsid, out)
    } catch (err) {
      if (i === 0) throw new SendMessageError('instagram_error', explainIgError(err), 502)
      console.error('[instagram] caption send failed:', err instanceof Error ? err.message : err)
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
      // Instagram's echo of this message can land first; claim that row.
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
        console.error('[instagram] saving sent message failed:', error.message)
      }
    }
    if (!id) {
      throw new SendMessageError('db_error', 'Sent to Instagram but failed to save the message', 500)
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
