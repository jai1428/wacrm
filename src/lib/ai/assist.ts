// AI sales assistant in the inbox (roadmap #62): one-tap suggested replies
// and a live brief of the open chat (intent, sentiment, lead score, summary,
// next step). Pure helpers: prompts and parsers. The route does the calls.

import type { ChatMessage } from './types'
import { INSIGHT_INTENTS, type InsightIntent, type InsightSentiment } from './insights'

/** How many messages a brief reads at most. */
export const BRIEF_MESSAGE_LIMIT = 60
/** Chats at least this long get a brief automatically when auto_brief is on. */
export const AUTO_BRIEF_MIN_MESSAGES = 12

export interface SuggestedReply {
  label: string
  text: string
}

export interface Suggestions {
  replies: SuggestedReply[]
  /** The business context and knowledge don't answer what the customer asked. */
  unsure: boolean
  language: string | null
}

export type LeadTemperature = 'hot' | 'warm' | 'cold'

export interface Brief {
  intent: InsightIntent
  sentiment: InsightSentiment
  score: number
  summary: string[]
  nextStep: string | null
  language: string | null
}

export const SUGGEST_INSTRUCTIONS = [
  'Instead of one reply, write exactly 3 different replies the business could send next, so the agent can pick one:',
  '1. a direct answer to what the customer said or asked;',
  '2. a short question that helps understand what they need (quantity, budget, location, timing);',
  '3. a reply that moves the conversation to the next step (a call, a visit, a quote, an order or a booking).',
  'Language: use the same language and script the customer writes in. If they write Hindi in English letters (Hinglish), reply in Hinglish in English letters. If they write in Hindi, Bengali, Tamil or another Indian script, reply in that script. Otherwise reply in English.',
  'Keep each reply short and natural for chat (1 to 3 sentences). No greetings like "Dear customer". No placeholders like [name].',
  'Set "unsure" to true when the business context and knowledge base above do not contain what is needed to answer the customer; then do not guess facts — say you will check and get back, or ask a question.',
  'Reply with JSON only, no other text, in this shape:',
  '{"language": "<the customer\'s language, e.g. English, Hinglish, Hindi, Bengali>", "unsure": true | false, "replies": [{"label": "<2 to 4 words in English saying what the reply does>", "text": "<the reply>"}, ...]}',
].join('\n')

export const BRIEF_SYSTEM_PROMPT = [
  'You help a sales agent catch up on a WhatsApp chat between a business and a customer that is still open.',
  'Messages marked "Customer" are the customer; "Business" are the business.',
  'Reply with JSON only, no other text, in this shape:',
  '{"intent": "<one of the list>", "sentiment": "positive" | "neutral" | "negative", "score": <0-100>, "summary": ["<point>", "<point>", "<point>"], "next_step": "<one sentence>", "language": "<the customer\'s language, e.g. English, Hinglish, Hindi>"}',
  `Intent must be exactly one of: ${INSIGHT_INTENTS.join('; ')}.`,
  'Sentiment is how the customer feels now.',
  'Score is how likely the customer is to buy soon: 80-100 ready (asked for price, availability or a quote, shared their requirement and timing, wants a call or visit); 50-79 interested; 20-49 early or vague; 0-19 not a buyer (support only, spam, job seeker, wrong number).',
  'Summary: up to 3 short points in English (max 20 words each): what they want, key details they gave (quantity, budget, location, timing), and what is still open. Latest facts win.',
  'next_step: one concrete thing the agent should do now, in English (max 25 words).',
  'Never include phone numbers, emails, addresses or payment details.',
].join('\n')

/** The chat as one user message (keeps who said what visible). */
export function briefMessages(chat: ChatMessage[]): ChatMessage[] {
  const transcript = chat
    .slice(-BRIEF_MESSAGE_LIMIT)
    .map((m) => `${m.role === 'user' ? 'Customer' : 'Business'}: ${m.content.slice(0, 600)}`)
    .join('\n')
  return [{ role: 'user', content: `Chat so far:\n${transcript}\n\nReturn the JSON now.` }]
}

function jsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const obj = JSON.parse(text.slice(start, end + 1))
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const clean = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').trim().slice(0, max) : ''

function languageOf(v: unknown): string | null {
  const s = clean(v, 40).replace(/[^\p{L} ()-]/gu, '').trim()
  return s || null
}

/** Reads the suggestions; a plain-text answer becomes a single reply. Null when there is nothing usable. */
export function parseSuggestions(text: string): Suggestions | null {
  const obj = jsonObject(text)
  if (!obj) {
    const plain = clean(text.replace(/```[a-z]*|```/gi, ''), 1000)
    return plain ? { replies: [{ label: '', text: plain }], unsure: false, language: null } : null
  }
  const seen = new Set<string>()
  const replies: SuggestedReply[] = []
  for (const r of Array.isArray(obj.replies) ? obj.replies : []) {
    const item: Record<string, unknown> = r && typeof r === 'object' ? (r as Record<string, unknown>) : { text: r }
    const body = clean(item.text, 1000)
    const key = body.toLowerCase()
    if (!body || seen.has(key)) continue
    seen.add(key)
    replies.push({ label: clean(item.label, 40), text: body })
    if (replies.length === 3) break
  }
  if (replies.length === 0) return null
  return { replies, unsure: obj.unsure === true, language: languageOf(obj.language) }
}

function pickIntent(raw: unknown): InsightIntent {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return INSIGHT_INTENTS.find((i) => i.toLowerCase() === v) ?? 'Other'
}

function pickSentiment(raw: unknown): InsightSentiment {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return v === 'positive' || v === 'negative' ? v : 'neutral'
}

function pickScore(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

/** Reads the brief. Null when there's no JSON at all. */
export function parseBrief(text: string): Brief | null {
  const obj = jsonObject(text)
  if (!obj) return null
  const points = (Array.isArray(obj.summary) ? obj.summary : typeof obj.summary === 'string' ? [obj.summary] : [])
    .map((p) => clean(p, 200))
    .filter(Boolean)
    .slice(0, 3)
  return {
    intent: pickIntent(obj.intent),
    sentiment: pickSentiment(obj.sentiment),
    score: pickScore(obj.score),
    summary: points,
    nextStep: clean(obj.next_step ?? obj.nextStep, 300) || null,
    language: languageOf(obj.language),
  }
}

export function leadTemperature(score: number): LeadTemperature {
  return score >= 70 ? 'hot' : score >= 40 ? 'warm' : 'cold'
}
