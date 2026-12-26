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
