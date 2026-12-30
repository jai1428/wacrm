// Instagram channel (roadmap #35): turn an Instagram webhook delivery
// into plain message events. Pure, no I/O, so it is easy to test with
// the payload shapes Meta documents.
//
// A delivery looks like:
//   { object: 'instagram', entry: [{ id: <our IG account id>, time,
//       messaging: [{ sender: {id}, recipient: {id}, timestamp,
//         message: { mid, text?, attachments?: [{type, payload: {url}}],
//                    is_echo?, is_deleted?, is_unsupported?, reply_to? } }] }] }
// Echoes (is_echo) are messages our account sent, from Metawox or from
// the Instagram app itself; the customer is then the recipient.

export type IgContentType = 'text' | 'image' | 'video' | 'audio' | 'document'

export interface IgAttachment {
  type: IgContentType
  url: string | null
}

export interface IgMessageEvent {
  /** Our Instagram professional account (entry.id). */
  accountIgId: string
  /** The Instagram user on the other side (IGSID). */
  customerId: string
  /** True when our account sent it. */
  isEcho: boolean
  mid: string
  text: string | null
  attachments: IgAttachment[]
  replyToMid: string | null
  /** Payload of a tapped quick reply (the button id we sent). */
  quickReplyPayload: string | null
  /** ISO time Meta gives for the message. */
  sentAt: string
}

const ATTACHMENT_TYPES: Record<string, IgContentType> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  file: 'document',
  ig_reel: 'video',
  reel: 'video',
  share: 'image',
  story_mention: 'image',
  animated_image: 'image',
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : typeof v === 'number' ? String(v) : null)

function toIso(ts: unknown): string {
  const n = typeof ts === 'number' ? ts : typeof ts === 'string' ? Number(ts) : NaN
  if (!Number.isFinite(n) || n <= 0) return new Date().toISOString()
  // Meta sends milliseconds for Instagram messaging; seconds elsewhere.
  return new Date(n < 1e12 ? n * 1000 : n).toISOString()
}

export function parseInstagramWebhook(body: unknown): IgMessageEvent[] {
  if (!isObj(body) || body.object !== 'instagram' || !Array.isArray(body.entry)) return []
  const out: IgMessageEvent[] = []
  for (const entry of body.entry) {
    if (!isObj(entry)) continue
    const accountIgId = str(entry.id)
    if (!accountIgId || !Array.isArray(entry.messaging)) continue
    for (const ev of entry.messaging) {
      if (!isObj(ev) || !isObj(ev.message)) continue
      const m = ev.message
      if (m.is_deleted === true || m.is_unsupported === true) continue
      const mid = str(m.mid)
      const senderId = isObj(ev.sender) ? str(ev.sender.id) : null
      const recipientId = isObj(ev.recipient) ? str(ev.recipient.id) : null
      if (!mid || !senderId || !recipientId) continue
      const isEcho: boolean = m.is_echo === true || senderId === accountIgId
      const customerId: string = isEcho ? recipientId : senderId
      if (customerId === accountIgId) continue

      const attachments: IgAttachment[] = []
      if (Array.isArray(m.attachments)) {
        for (const a of m.attachments) {
          if (!isObj(a)) continue
          const type = ATTACHMENT_TYPES[String(a.type)]
          if (!type) continue
          attachments.push({ type, url: isObj(a.payload) ? str(a.payload.url) : null })
        }
      }
      const text = str(m.text)
      if (!text && attachments.length === 0) continue

      out.push({
        accountIgId,
        customerId,
        isEcho,
        mid,
        text,
        attachments,
        replyToMid: isObj(m.reply_to) ? str(m.reply_to.mid) : null,
        quickReplyPayload: isObj(m.quick_reply) ? str(m.quick_reply.payload) : null,
        sentAt: toIso(ev.timestamp),
      })
    }
  }
  return out
}

/** What the inbox list shows for a message with no text. */
export function previewText(e: Pick<IgMessageEvent, 'text' | 'attachments'>): string {
  if (e.text) return e.text
  const first = e.attachments[0]?.type ?? 'text'
  return `[${first}]`
}

/** Instagram rejects texts over 1,000 bytes (UTF-8). */
export const IG_TEXT_MAX_BYTES = 1000

export function fitsInstagramText(text: string): boolean {
  return new TextEncoder().encode(text).length <= IG_TEXT_MAX_BYTES
}

// ---- Comments (roadmap #35, phase 3) ------------------------------------
//
// Comment deliveries come as `changes`:
//   { object: 'instagram', entry: [{ id: <our IG id>, time, changes: [{
//       field: 'comments', value: { id, text, parent_id?, from: { id, username },
//       media: { id, media_product_type } } }] }] }

export interface IgCommentEvent {
  accountIgId: string
  commentId: string
  parentId: string | null
  mediaId: string | null
  mediaType: string | null
  fromId: string
  fromUsername: string | null
  text: string
  sentAt: string
}

export function parseInstagramComments(body: unknown): IgCommentEvent[] {
  if (!isObj(body) || body.object !== 'instagram' || !Array.isArray(body.entry)) return []
  const out: IgCommentEvent[] = []
  for (const entry of body.entry) {
    if (!isObj(entry) || !Array.isArray(entry.changes)) continue
    const accountIgId = str(entry.id)
    if (!accountIgId) continue
    for (const change of entry.changes) {
      if (!isObj(change) || change.field !== 'comments' || !isObj(change.value)) continue
      const v = change.value
      const commentId = str(v.id)
      const from = isObj(v.from) ? v.from : null
      const fromId = from ? str(from.id) : null
      if (!commentId || !fromId) continue
      // Our own replies come back as comments too.
      if (fromId === accountIgId) continue
      const media = isObj(v.media) ? v.media : null
      out.push({
        accountIgId,
        commentId,
        parentId: str(v.parent_id),
        mediaId: media ? str(media.id) : null,
        mediaType: media ? str(media.media_product_type) : null,
        fromId,
        fromUsername: from ? str(from.username) : null,
        text: typeof v.text === 'string' ? v.text : '',
        sentAt: toIso(entry.time),
      })
    }
  }
  return out
}

/** Lowercase, trim and drop empty or repeated keywords. */
export function normalizeKeywords(raw: readonly string[]): string[] {
  const seen = new Set<string>()
  for (const k of raw) {
    const t = k.trim().toLowerCase()
    if (t && t.length <= 60) seen.add(t)
  }
  return [...seen].slice(0, 20)
}

export interface IgCommentRule {
  id: string
  keywords: string[]
  media_id: string | null
  is_active: boolean
  /** 'intent': fires on the AI's intent (migration 112). Missing means keywords. */
  match_type?: string | null
  /** For intent rules; empty means any buying intent (buy, price, info). */
  intents?: string[] | null
}

const BUYING = ['buy', 'price', 'info']

/**
 * The first active rule that fits a comment: right post (or all posts)
 * and, when it has keywords, one of them appears in the comment. Intent
 * rules fit when the AI tagged the comment with one of their intents.
 * Keywords match whole words or phrases, ignoring case.
 */
export function matchCommentRule<R extends IgCommentRule>(
  rules: readonly R[],
  comment: { text: string; mediaId: string | null; intent?: string | null }
): R | null {
  const text = ` ${comment.text.toLowerCase().replace(/[^\p{L}\p{N}#@]+/gu, ' ')} `
  for (const rule of rules) {
    if (!rule.is_active) continue
    if (rule.media_id && rule.media_id !== comment.mediaId) continue
    if (rule.match_type === 'intent') {
      // Intent rules wait for the AI's tag; untagged comments never match.
      const wanted = rule.intents && rule.intents.length > 0 ? rule.intents : BUYING
      if (comment.intent && wanted.includes(comment.intent)) return rule
      continue
    }
    if (rule.keywords.length === 0) return rule
    const hit = rule.keywords.some((k) => {
      const kw = k.toLowerCase().replace(/[^\p{L}\p{N}#@]+/gu, ' ').trim()
      return kw && text.includes(` ${kw} `)
    })
    if (hit) return rule
  }
  return null
}

/** Fill {username} in a reply. */
export function fillCommentReply(template: string, username: string | null): string {
  if (username) return template.replace(/\{username\}/g, `@${username}`).trim()
  return template.replace(/\s*\{username\}/g, '').replace(/[ \t]{2,}/g, ' ').trim()
}
