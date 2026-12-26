// Instagram channel (roadmap #35, phase 2): sending from the Flows and
// automation engines and the AI agent. The engines call
// instagramTargetFor() first; for an Instagram conversation they send
// here instead of through WhatsApp.

import type { SupabaseClient } from '@supabase/supabase-js'

import type { InteractiveButton, InteractiveListSection } from '@/lib/whatsapp/interactive'
import { explainIgError, sendIgMessage, type IgOutgoing, type IgQuickReply } from './api'
import { loadIgAccountForWorkspace } from './server'
import { IG_TEXT_MAX_BYTES } from './webhook'

export interface IgEngineTarget {
  token: string
  igsid: string
}

/** Instagram allows 13 quick replies of 20 characters each. */
export const IG_MAX_QUICK_REPLIES = 13
const IG_QUICK_REPLY_TITLE = 20

/**
 * The Instagram recipient for a conversation, or null when it is a
 * WhatsApp conversation. Throws when Instagram can't be used.
 */
export async function instagramTargetFor(
  db: SupabaseClient,
  accountId: string,
  conversationId: string
): Promise<IgEngineTarget | null> {
  const { data } = await db
    .from('conversations')
    .select('channel, contact:contacts(instagram_id)')
    .eq('id', conversationId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data || data.channel !== 'instagram') return null
  const contact = (Array.isArray(data.contact) ? data.contact[0] : data.contact) as { instagram_id: string | null } | null
  if (!contact?.instagram_id) throw new Error('This Instagram contact has no Instagram account id.')
  const ig = await loadIgAccountForWorkspace(db, accountId)
  if (!ig || ig.status !== 'connected') throw new Error('Instagram is not connected. Connect it in Settings → Instagram.')
  return { token: ig.token, igsid: contact.instagram_id }
}

const bytes = (s: string) => new TextEncoder().encode(s).length

/**
 * Split text into parts Instagram accepts (1,000 bytes each), breaking
 * at paragraphs, then lines, then sentences, then words.
 */
export function splitForInstagram(text: string, max = IG_TEXT_MAX_BYTES): string[] {
  const clean = text.trim()
  if (!clean) return []
  if (bytes(clean) <= max) return [clean]
  const out: string[] = []
  let rest = clean
  while (rest && bytes(rest) > max) {
    // Longest prefix that fits.
    let lo = 1
    let hi = rest.length
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (bytes(rest.slice(0, mid)) <= max) lo = mid
      else hi = mid - 1
    }
    const fit = rest.slice(0, lo)
    let cut = -1
    for (const sep of ['\n\n', '\n', '. ', '! ', '? ', '। ', ' ']) {
      const at = fit.lastIndexOf(sep)
      if (at > fit.length * 0.4) {
        cut = at + sep.length
        break
      }
    }
    if (cut <= 0) cut = lo
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out.filter(Boolean)
}

function chip(title: string): string {
  const t = title.trim()
  return t.length <= IG_QUICK_REPLY_TITLE ? t : `${t.slice(0, IG_QUICK_REPLY_TITLE - 1)}…`
}

/** WhatsApp reply buttons become Instagram quick replies under the text. */
export function buttonsToInstagram(args: {
  bodyText: string
  headerText?: string
  footerText?: string
  buttons: InteractiveButton[]
}): IgOutgoing[] {
  const text = [args.headerText, args.bodyText, args.footerText].filter((x) => x && x.trim()).join('\n\n')
  return withQuickReplies(text, args.buttons.map((b) => ({ title: chip(b.title), payload: b.id })))
}

/** A WhatsApp list becomes quick replies too (first 13 rows). */
export function listToInstagram(args: {
  bodyText: string
  headerText?: string
  footerText?: string
  sections: InteractiveListSection[]
}): IgOutgoing[] {
  const rows = args.sections.flatMap((s) => s.rows)
  const text = [args.headerText, args.bodyText, args.footerText].filter((x) => x && x.trim()).join('\n\n')
  return withQuickReplies(
    text,
    rows.slice(0, IG_MAX_QUICK_REPLIES).map((r) => ({ title: chip(r.title), payload: r.id }))
  )
}

function withQuickReplies(text: string, quickReplies: IgQuickReply[]): IgOutgoing[] {
  const parts = splitForInstagram(text || ' ')
  const out: IgOutgoing[] = parts.map((p) => ({ kind: 'text', text: p }))
  const last = out[out.length - 1]
  if (last && last.kind === 'text') last.quickReplies = quickReplies.slice(0, IG_MAX_QUICK_REPLIES)
  return out
}

/** Plain text, split if needed. */
export function textToInstagram(text: string): IgOutgoing[] {
  return splitForInstagram(text).map((p) => ({ kind: 'text', text: p }))
}

/** A photo, video, voice note or file, then its caption as a message. */
export function mediaToInstagram(kind: 'image' | 'video' | 'audio' | 'document', url: string, caption?: string | null): IgOutgoing[] {
  const media: IgOutgoing = { kind: kind === 'document' ? 'file' : kind, url }
  return [media, ...textToInstagram(caption ?? '')]
}

/** The messages row for one Instagram part. */
export function rowForPart(out: IgOutgoing): Record<string, unknown> {
  if (out.kind === 'text') return { content_type: 'text', content_text: out.text, media_url: null }
  return { content_type: out.kind === 'file' ? 'document' : out.kind, content_text: null, media_url: out.url }
}

/**
 * Send prepared Instagram messages for a bot (flow, automation or AI).
 * Each part is saved as its own bot message under Instagram's id, so the
 * echo Instagram sends back for it is recognised and not shown twice.
 * Returns the id of the last part (the one carrying any quick replies).
 */
export async function engineSendInstagram(
  db: SupabaseClient,
  target: IgEngineTarget,
  args: {
    accountId: string
    conversationId: string
    outgoing: IgOutgoing[]
    /** Extra columns for every part, e.g. ai_generated. */
    rowExtra?: Record<string, unknown>
    /** Extra columns for the last part, e.g. the interactive payload. */
    finalRow?: Record<string, unknown>
    lastMessageText: string
  }
): Promise<{ whatsapp_message_id: string }> {
  if (args.outgoing.length === 0) throw new Error('Nothing to send on Instagram.')
  let lastMid = ''
  for (const [i, out] of args.outgoing.entries()) {
    let mid: string
    try {
      mid = await sendIgMessage(target.token, target.igsid, out)
    } catch (err) {
      if (i === 0) throw new Error(explainIgError(err))
      console.error('[instagram] follow-up part failed:', err instanceof Error ? err.message : err)
      break
    }
    lastMid = mid
    const isLast = i === args.outgoing.length - 1
    const columns = { ...rowForPart(out), ...(args.rowExtra ?? {}), ...(isLast ? (args.finalRow ?? {}) : {}), status: 'sent' }
    const { error } = await db
      .from('messages')
      .insert({ conversation_id: args.conversationId, sender_type: 'bot', message_id: mid, ...columns })
    if (error) {
      if (error.code === '23505') {
        // Instagram's echo got here first and was saved as an agent message.
        await db
          .from('messages')
          .update({ sender_type: 'bot', ...columns })
          .eq('conversation_id', args.conversationId)
          .eq('message_id', mid)
      } else {
        throw new Error(`Sent on Instagram but saving the message failed: ${error.message}`)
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
