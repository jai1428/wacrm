// Instagram comment auto-reply rules (roadmap #35, phase 3): input checks.

import { isCommentIntent, WA_LINK_PLACEHOLDER, WA_LINK_ROOM } from '@/lib/intent/intent'
import { normalizeKeywords } from './webhook'

export interface RuleInput {
  channel: 'instagram' | 'facebook'
  name: string
  keywords: string[]
  /** 'keywords' or 'intent' (the AI's tag, roadmap #60). */
  match_type: 'keywords' | 'intent'
  /** For intent rules; empty means any buying intent. */
  intents: string[]
  media_id: string | null
  media_label: string | null
  public_reply: string | null
  private_reply: string | null
  is_active: boolean
}

export type RuleCheck = { ok: true; value: RuleInput } | { ok: false; error: string }

const clean = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t.slice(0, max) : null
}

/** A DM's size in bytes once {whatsapp_link} is filled in. */
export function dmLength(text: string): number {
  const links = text.split(WA_LINK_PLACEHOLDER).length - 1
  const rest = text.split(WA_LINK_PLACEHOLDER).join('')
  return new TextEncoder().encode(rest).length + links * WA_LINK_ROOM
}

export function parseRuleInput(body: unknown): RuleCheck {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const name = clean(b.name, 80)
  if (!name) return { ok: false, error: 'name_required' }
  const rawKeywords = Array.isArray(b.keywords)
    ? b.keywords.filter((k): k is string => typeof k === 'string')
    : typeof b.keywords === 'string'
      ? b.keywords.split(',')
      : []
  const channel = b.channel === 'facebook' ? 'facebook' : 'instagram'
  // Facebook post ids are "<page id>_<post id>".
  const idPattern = channel === 'facebook' ? /^\d{5,30}(_\d{5,30})?$/ : /^\d{5,30}$/
  const media_id = typeof b.media_id === 'string' && idPattern.test(b.media_id) ? b.media_id : null
  const public_reply = clean(b.public_reply, 2200)
  const private_reply = clean(b.private_reply, 1000)
  if (!public_reply && !private_reply) return { ok: false, error: 'reply_required' }
  if (private_reply && dmLength(private_reply) > 1000) return { ok: false, error: 'private_too_long' }
  const match_type = b.match_type === 'intent' ? 'intent' : 'keywords'
  const intents = Array.isArray(b.intents) ? [...new Set(b.intents.filter(isCommentIntent))] : []
  return {
    ok: true,
    value: {
      channel,
      name,
      keywords: match_type === 'intent' ? [] : normalizeKeywords(rawKeywords),
      match_type,
      intents: match_type === 'intent' ? intents : [],
      media_id,
      media_label: media_id ? clean(b.media_label, 120) : null,
      public_reply,
      private_reply,
      is_active: b.is_active !== false,
    },
  }
}
