// Facebook Messenger channel (phase 2): sending from the Flows and
// automation engines and the AI agent. Like Instagram, the engines call
// messengerTargetFor() first; for a Messenger conversation they send
// here instead of through WhatsApp. Messages are built in Instagram's
// shape (text with quick replies, or a media URL), which Messenger
// accepts as is.

import type { SupabaseClient } from '@supabase/supabase-js'

import type { IgOutgoing } from '@/lib/instagram/api'
import { explainMessengerError, MESSENGER_TEXT_MAX, sendMessengerMessage, type MessengerOutgoing } from './api'
import { loadPageForWorkspace } from './server'

export interface MessengerEngineTarget {
  token: string
  psid: string
}

/**
 * The Messenger recipient for a conversation, or null when it is not a
 * Messenger conversation. Throws when Messenger can't be used.
 */
export async function messengerTargetFor(
  db: SupabaseClient,
  accountId: string,
  conversationId: string
): Promise<MessengerEngineTarget | null> {
  const { data } = await db
    .from('conversations')
    .select('channel, contact:contacts(messenger_id)')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data || data.channel !== 'messenger') return null
  const contact = (Array.isArray(data.contact) ? data.contact[0] : data.contact) as { messenger_id: string | null } | null
  if (!contact?.messenger_id) throw new Error('This Messenger contact has no Messenger id.')
  const page = await loadPageForWorkspace(db, accountId)
  if (!page || page.status !== 'connected') throw new Error('Messenger is not connected. Connect a Facebook Page in Settings → Messenger.')
  return { token: page.token, psid: contact.messenger_id }
}

/** Split text into Messenger-sized parts (2,000 characters), at paragraphs, lines, sentences or words. */
export function splitForMessenger(text: string, max = MESSENGER_TEXT_MAX): string[] {
  const clean = text.trim()
  if (!clean) return []
  const out: string[] = []
  let rest = clean
  while (rest.length > max) {
    const fit = rest.slice(0, max)
    let cut = -1
    for (const sep of ['\n\n', '\n', '. ', '! ', '? ', '। ', ' ']) {
      const at = fit.lastIndexOf(sep)
      if (at > max * 0.4) {
        cut = at + sep.length
        break
      }
    }
    if (cut <= 0) cut = max
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out.filter(Boolean)
}

/**
 * Instagram-shaped parts → Messenger parts. Text parts were split for
 * Instagram's 1,000-byte limit, which is within Messenger's; they are
 * still re-split defensively.
 */
export function toMessengerOutgoing(parts: IgOutgoing[]): MessengerOutgoing[] {
  const out: MessengerOutgoing[] = []
  for (const p of parts) {
    if (p.kind !== 'text') {
      out.push({ kind: p.kind, url: p.url })
      continue
    }
    const pieces = splitForMessenger(p.text || ' ')
    pieces.forEach((text, i) => {
      const last = i === pieces.length - 1
      out.push(last && p.quickReplies?.length ? { kind: 'text', text, quickReplies: p.quickReplies } : { kind: 'text', text })
    })
  }
  return out
}

function rowForPart(out: MessengerOutgoing): Record<string, unknown> {
  if (out.kind === 'text') return { content_type: 'text', content_text: out.text, media_url: null }
  return { content_type: out.kind === 'file' ? 'document' : out.kind, content_text: null, media_url: out.url }
}

/**
 * Send prepared messages for a bot (flow, automation or AI). Each part is
 * saved under Messenger's id so its echo is recognised, not shown twice.
 */
export async function engineSendMessenger(
  db: SupabaseClient,
  target: MessengerEngineTarget,
  args: {
    accountId: string
    conversationId: string
    outgoing: IgOutgoing[]
    rowExtra?: Record<string, unknown>
    finalRow?: Record<string, unknown>
    lastMessageText: string
  }
): Promise<{ whatsapp_message_id: string }> {
  const parts = toMessengerOutgoing(args.outgoing)
  if (parts.length === 0) throw new Error('Nothing to send on Messenger.')
  let lastMid = ''
  for (const [i, out] of parts.entries()) {
    let mid: string
    try {
      mid = await sendMessengerMessage(target.token, target.psid, out)
    } catch (err) {
      if (i === 0) throw new Error(explainMessengerError(err))
      console.error('[messenger] follow-up part failed:', err instanceof Error ? err.message : err)
      break
    }
    lastMid = mid
    const isLast = i === parts.length - 1
    const columns = { ...rowForPart(out), ...(args.rowExtra ?? {}), ...(isLast ? (args.finalRow ?? {}) : {}), status: 'sent' }
    const { error } = await db
      .from('messages')
      .insert({ conversation_id: args.conversationId, sender_type: 'bot', message_id: mid, ...columns })
    if (error) {
      if (error.code === '23505') {
        // Messenger's echo got here first and was saved as an agent message.
        await db
          .from('messages')
          .update({ sender_type: 'bot', ...columns })
          .eq('conversation_id', args.conversationId)
          .eq('message_id', mid)
      } else {
        throw new Error(`Sent on Messenger but saving the message failed: ${error.message}`)
      }
    }
  }
  const now = new Date().toISOString()
  await db
    .from('conversations')
    .update({ last_message_text: args.lastMessageText, last_message_at: now, updated_at: now })
    .eq('id', args.conversationId)
    .eq('account_id', args.accountId)
  return { whatsapp_message_id: lastMid }
}
