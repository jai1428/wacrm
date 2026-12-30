// Intent Capture (roadmap #60): what a comment's author wants, and the
// WhatsApp link that carries them from a comment to a WhatsApp chat.
// Pure helpers; the server side is in ./server.ts.

import { waMeUrl } from '@/lib/wa-links'

/** What a comment asks for. Fixed so rules and reports stay comparable. */
export const COMMENT_INTENTS = ['buy', 'price', 'info', 'support', 'complaint', 'praise', 'spam', 'other'] as const
export type CommentIntent = (typeof COMMENT_INTENTS)[number]

/** Intents that mean "this person may buy". The default for intent rules. */
export const BUYING_INTENTS: readonly CommentIntent[] = ['buy', 'price', 'info']

export const isCommentIntent = (v: unknown): v is CommentIntent =>
  typeof v === 'string' && (COMMENT_INTENTS as readonly string[]).includes(v)

export const isBuyingIntent = (v: string | null | undefined): boolean =>
  !!v && (BUYING_INTENTS as readonly string[]).includes(v)

export const INTENT_SYSTEM_PROMPT = [
  'You read one comment that someone left on a business\'s Instagram or Facebook post and say what the person wants.',
  'Comments can be in English, Hindi, Hinglish or any Indian language, and can be very short ("price?", "dm", "kitne ka hai").',
  'Reply with JSON only, no other text: {"intent": "<one word>"}',
  'Use exactly one of:',
  '- buy: wants to buy, order, book, enrol or asks how to get it',
  '- price: asks the price, cost, fees, rate or discount',
  '- info: asks for details, a link, size, availability, location, timing, or says "dm", "details", "interested", "send info"',
  '- support: has a problem with an order, delivery, payment or service',
  '- complaint: unhappy, angry or warning others',
  '- praise: compliments, thanks, emojis of love or approval',
  '- spam: promotes something else, follow-for-follow, scams, links to other pages',
  '- other: anything else, including tagging friends',
].join('\n')

/** The comment (and a little of the post, for context) as one user message. */
export function intentMessages(comment: string, postCaption: string | null) {
  const caption = (postCaption ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
  const text = comment.replace(/\s+/g, ' ').trim().slice(0, 600)
  return [
    {
      role: 'user' as const,
      content: `${caption ? `Post: ${caption}\n` : ''}Comment: ${text}\n\nReturn the JSON now.`,
    },
  ]
}

/** Reads the model's answer; tolerates code fences, extra text and a bare word. */
export function parseIntent(text: string): CommentIntent | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(text.slice(start, end + 1)) as { intent?: unknown }
      const v = typeof obj.intent === 'string' ? obj.intent.trim().toLowerCase() : ''
      if (isCommentIntent(v)) return v
    } catch {
      // fall through to a bare word
    }
  }
  const word = text.trim().toLowerCase().replace(/[^a-z]/g, '')
  return isCommentIntent(word) ? word : null
}

/* ------------------------------------------------------------------ */
/* WhatsApp hand-off link                                              */
/* ------------------------------------------------------------------ */

export const WA_LINK_PLACEHOLDER = '{whatsapp_link}'

/** Characters a {whatsapp_link} may take in a reply (wa.me, number, encoded message and code). */
export const WA_LINK_ROOM = 220

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

/** Six letters and digits, without look-alikes (0/O, 1/I/L). */
export function handoffCode(): string {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('')
}

/** The reference people send back; the database trigger reads "(Ref ABC123)". */
export const refTag = (code: string) => `(Ref ${code})`

/** Finds a reference code in a WhatsApp message (same pattern as migration 112). */
export function findRefCode(text: string | null | undefined): string | null {
  const m = /\(ref[: ]*([a-z0-9]{6})\)/i.exec(text ?? '')
  return m ? m[1].toUpperCase() : null
}

export const DEFAULT_WA_MESSAGE = "Hi! I saw your post and I'd like to know more."

/** The wa.me link with the first message and its reference typed in. */
export function handoffUrl(phone: string, message: string | null | undefined, code: string): string {
  const first = (message ?? '').trim() || DEFAULT_WA_MESSAGE
  return waMeUrl(phone, `${first} ${refTag(code)}`)
}

export const hasWaLink = (text: string | null | undefined): boolean => !!text && text.includes(WA_LINK_PLACEHOLDER)

/** Puts the link in place of {whatsapp_link}; with no link, the placeholder (and the space before it) is dropped. */
export function fillWaLink(text: string, url: string | null): string {
  if (!hasWaLink(text)) return text
  if (url) return text.split(WA_LINK_PLACEHOLDER).join(url)
  return text
    .replace(/[ \t]*\{whatsapp_link\}/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}
