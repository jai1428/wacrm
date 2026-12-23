import type { ChatMessage } from './types'

export const FOLLOW_UP_SYSTEM_PROMPT = [
  'You write one short WhatsApp follow-up for a business whose customer has gone quiet.',
  'Read the chat. Write a single friendly, polite nudge (1 or 2 sentences, under 220 characters) that:',
  '- picks up exactly where the chat left off and invites a reply (a simple question works well);',
  '- uses the same language and tone as the customer (Hinglish if they wrote Hinglish);',
  '- does not repeat earlier messages, apologise, pressure, or offer discounts, prices, dates or promises that are not already in the chat;',
  '- has no placeholders, no links, and no sign-off name.',
  'If a follow-up would be inappropriate (the customer said no, asked to stop, the matter is finished, or it was a complaint), reply with exactly: SKIP',
  'Reply with the message text only.',
].join('\n')

const PLACEHOLDER = /\[[^\]]*\]|\{\{[^}]*\}\}|<[^>]+>|\bXXX\b/i
const LINK = /https?:\/\/|www\./i

/**
 * The follow-up to send, or null when it should not be sent: the model
 * said SKIP, the text is empty, too long, has a placeholder or a link,
 * or just repeats the business's last message.
 */
export function cleanFollowUp(raw: string, chat: ChatMessage[]): string | null {
  let text = raw.trim()
  if (!text || /^skip\b/i.test(text)) return null
  // Strip wrapping quotes the model sometimes adds.
  text = text.replace(/^["'“‘]+|["'”’]+$/g, '').trim()
  if (!text || text.length > 300) return null
  if (PLACEHOLDER.test(text) || LINK.test(text)) return null
  const lastOurs = [...chat].reverse().find((m) => m.role === 'assistant')?.content.trim().toLowerCase()
  if (lastOurs && lastOurs === text.toLowerCase()) return null
  return text
}

/** True when the customer has asked not to be messaged. Checked before calling the AI. */
export function customerOptedOut(chat: ChatMessage[]): boolean {
  const theirs = chat.filter((m) => m.role === 'user').slice(-3).map((m) => m.content.toLowerCase())
  return theirs.some((t) => /\b(stop|unsubscribe|don'?t (message|text|call)|not interested|no thanks|remove me)\b/.test(t))
}
