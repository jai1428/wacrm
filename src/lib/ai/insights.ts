import type { ChatMessage } from './types'

/** What a chat was about. Fixed so trends can be compared over time. */
export const INSIGHT_INTENTS = [
  'Sales enquiry',
  'Pricing',
  'Booking or appointment',
  'Order or delivery',
  'Payment or billing',
  'Support or how-to',
  'Complaint',
  'Feedback',
  'Spam',
  'Other',
] as const

export type InsightIntent = (typeof INSIGHT_INTENTS)[number]
export type InsightSentiment = 'positive' | 'neutral' | 'negative'

export interface ParsedInsight {
  intent: InsightIntent
  sentiment: InsightSentiment
  summary: string | null
}

export const INSIGHT_SYSTEM_PROMPT = [
  'You review a finished WhatsApp chat between a business and a customer.',
  'The messages marked "user" are the customer; "assistant" are the business.',
  'Reply with JSON only, no other text, in this shape:',
  '{"intent": "<one of the list>", "sentiment": "positive" | "neutral" | "negative", "summary": "<one short sentence, max 25 words, in English>"}',
  `Intent must be exactly one of: ${INSIGHT_INTENTS.join('; ')}.`,
  'Sentiment is how the customer felt by the end of the chat.',
  'Never include phone numbers, emails, addresses or payment details in the summary.',
].join('\n')

/** The chat as one user message for the classifier (keeps roles visible). */
export function insightMessages(chat: ChatMessage[]): ChatMessage[] {
  const transcript = chat
    .slice(-40)
    .map((m) => `${m.role === 'user' ? 'Customer' : 'Business'}: ${m.content.slice(0, 600)}`)
    .join('\n')
  return [{ role: 'user', content: `Chat:\n${transcript}\n\nReturn the JSON now.` }]
}

function pickIntent(raw: unknown): InsightIntent {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return INSIGHT_INTENTS.find((i) => i.toLowerCase() === v) ?? 'Other'
}

function pickSentiment(raw: unknown): InsightSentiment {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return v === 'positive' || v === 'negative' ? v : 'neutral'
}

/** Reads the model's answer; tolerates code fences and extra text. Null when there's no JSON at all. */
export function parseInsight(text: string): ParsedInsight | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>
  } catch {
    return null
  }
  const summaryRaw = typeof obj.summary === 'string' ? obj.summary.replace(/\s+/g, ' ').trim() : ''
  return {
    intent: pickIntent(obj.intent),
    sentiment: pickSentiment(obj.sentiment),
    summary: summaryRaw ? summaryRaw.slice(0, 300) : null,
  }
}
