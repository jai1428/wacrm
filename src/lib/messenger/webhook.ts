// Facebook Messenger channel: turn a Page webhook delivery into plain
// message events. Pure, no I/O.
//
// A delivery looks like:
//   { object: 'page', entry: [{ id: <our Page id>, time,
//       messaging: [{ sender: {id}, recipient: {id}, timestamp,
//         message?: { mid, text?, attachments?: [{type, payload: {url}}],
//                     quick_reply?: {payload}, is_echo?, reply_to? },
//         postback?: { mid?, title, payload } }] }] }
// Echoes (is_echo) are messages the Page sent, from Metawox or from
// Facebook itself; the customer is then the recipient. A tapped button
// (postback) is stored as a customer message with the button title.

export type MessengerContentType = 'text' | 'image' | 'video' | 'audio' | 'document'

export interface MessengerAttachment {
  type: MessengerContentType
  url: string | null
}

export interface MessengerEvent {
  /** Our Facebook Page (entry.id). */
  pageId: string
  /** The person on the other side (Page-scoped ID). */
  customerId: string
  isEcho: boolean
  mid: string
  text: string | null
  attachments: MessengerAttachment[]
  replyToMid: string | null
  /** Payload of a tapped quick reply or button. */
  quickReplyPayload: string | null
  sentAt: string
}

const ATTACHMENT_TYPES: Record<string, MessengerContentType> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  file: 'document',
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : typeof v === 'number' ? String(v) : null)

function toIso(ts: unknown): string {
  const n = typeof ts === 'number' ? ts : typeof ts === 'string' ? Number(ts) : NaN
  if (!Number.isFinite(n) || n <= 0) return new Date().toISOString()
  return new Date(n < 1e12 ? n * 1000 : n).toISOString()
}

export function parseMessengerWebhook(body: unknown): MessengerEvent[] {
  if (!isObj(body) || body.object !== 'page' || !Array.isArray(body.entry)) return []
  const out: MessengerEvent[] = []
  for (const entry of body.entry) {
    if (!isObj(entry)) continue
    const pageId = str(entry.id)
    // standby: deliveries while another app owns the thread (handover protocol).
    const items = [
      ...(Array.isArray(entry.messaging) ? entry.messaging : []),
      ...(Array.isArray(entry.standby) ? entry.standby : []),
    ]
    if (!pageId || items.length === 0) continue
    for (const ev of items) {
      if (!isObj(ev)) continue
      const senderId = isObj(ev.sender) ? str(ev.sender.id) : null
      const recipientId = isObj(ev.recipient) ? str(ev.recipient.id) : null
      if (!senderId || !recipientId) continue

      if (isObj(ev.postback)) {
        const p = ev.postback
        if (senderId === pageId) continue
        const title = str(p.title)
        const payload = str(p.payload)
        if (!title && !payload) continue
        out.push({
          pageId,
          customerId: senderId,
          isEcho: false,
          mid: str(p.mid) ?? `postback:${senderId}:${String(ev.timestamp ?? Date.now())}`,
          text: title ?? payload,
          attachments: [],
          replyToMid: null,
          quickReplyPayload: payload,
          sentAt: toIso(ev.timestamp),
        })
        continue
      }

      if (!isObj(ev.message)) continue
      const m = ev.message
      const mid = str(m.mid)
      if (!mid) continue
      const isEcho: boolean = m.is_echo === true || senderId === pageId
      const customerId: string = isEcho ? recipientId : senderId
      if (customerId === pageId) continue

      const attachments: MessengerAttachment[] = []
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
        pageId,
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
export function messengerPreview(e: Pick<MessengerEvent, 'text' | 'attachments'>): string {
  if (e.text) return e.text
  return `[${e.attachments[0]?.type ?? 'text'}]`
}
