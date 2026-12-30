// Intent Capture (roadmap #60), server side: tag comments with the AI
// and make {whatsapp_link} hand-off links.

import type { SupabaseClient } from '@supabase/supabase-js'

import { loadTaskAi, runAiTask } from '@/lib/ai/tasks'
import { loadWaConnection } from '@/lib/calls/meta'
import { phoneDigits, isValidWaPhone } from '@/lib/wa-links'
import { getNumberProfile } from '@/lib/whatsapp/number-tools'
import {
  fillWaLink,
  handoffCode,
  handoffUrl,
  hasWaLink,
  INTENT_SYSTEM_PROMPT,
  intentMessages,
  parseIntent,
  type CommentIntent,
} from './intent'

export interface IntentSettings {
  enabled: boolean
  phone: string | null
  message: string | null
}

export async function loadIntentSettings(db: SupabaseClient, accountId: string): Promise<IntentSettings> {
  const { data } = await db
    .from('ai_features')
    .select('intent_capture_enabled, intent_wa_phone, intent_wa_message')
    .eq('account_id', accountId)
    .maybeSingle()
  return {
    enabled: Boolean(data?.intent_capture_enabled),
    phone: (data?.intent_wa_phone as string | null) ?? null,
    message: (data?.intent_wa_message as string | null) ?? null,
  }
}

/**
 * The WhatsApp number for hand-off links: the one saved in settings, else
 * the workspace's connected number (asked from Meta once, then saved).
 */
export async function resolveWaPhone(db: SupabaseClient, accountId: string, settings?: IntentSettings): Promise<string | null> {
  const s = settings ?? (await loadIntentSettings(db, accountId))
  if (s.phone && isValidWaPhone(s.phone)) return s.phone
  const conn = await loadWaConnection(db, accountId).catch(() => null)
  if (!conn) return null
  try {
    const profile = await getNumberProfile({ phoneNumberId: conn.phoneNumberId, token: conn.token })
    const digits = phoneDigits(profile.displayPhoneNumber)
    if (!isValidWaPhone(digits)) return null
    await db
      .from('ai_features')
      .upsert({ account_id: accountId, intent_wa_phone: digits, updated_at: new Date().toISOString() }, { onConflict: 'account_id' })
    return digits
  } catch (err) {
    console.error('[intent] could not read the WhatsApp number:', err instanceof Error ? err.message : err)
    return null
  }
}

/**
 * Tag one stored comment with what its author wants. Does nothing when
 * Intent Capture is off or the workspace has no AI (or no AI balance).
 * Never throws: a failed call leaves the comment untagged.
 */
export async function tagCommentIntent(
  db: SupabaseClient,
  accountId: string,
  comment: { id: string; text: string; caption: string | null },
  settings?: IntentSettings
): Promise<CommentIntent | null> {
  const s = settings ?? (await loadIntentSettings(db, accountId))
  if (!s.enabled || !comment.text.trim()) return null
  try {
    const ai = await loadTaskAi(db, accountId)
    if (!ai.ok) return null
    const answer = await runAiTask(db, {
      accountId,
      config: ai.config,
      systemPrompt: INTENT_SYSTEM_PROMPT,
      messages: intentMessages(comment.text, comment.caption),
      mode: 'intent',
      conversationId: null,
    })
    const intent = parseIntent(answer) ?? 'other'
    await db.from('instagram_comments').update({ intent, intent_at: new Date().toISOString() }).eq('id', comment.id)
    return intent
  } catch (err) {
    console.error('[intent] tagging failed:', err instanceof Error ? err.message : err)
    return null
  }
}

/** A new hand-off for a comment: its code is unique in the workspace. */
async function createHandoff(db: SupabaseClient, accountId: string, commentId: string): Promise<string | null> {
  const { data: c } = await db
    .from('instagram_comments')
    .select('channel, media_id, intent')
    .eq('id', commentId)
    .eq('account_id', accountId)
    .maybeSingle()
  if (!c) return null
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = handoffCode()
    const { error } = await db.from('social_handoffs').insert({
      account_id: accountId,
      code,
      comment_id: commentId,
      channel: c.channel === 'facebook' ? 'facebook' : 'instagram',
      media_id: (c.media_id as string | null) ?? null,
      intent: (c.intent as string | null) ?? null,
    })
    if (!error) return code
    if (error.code !== '23505') {
      console.error('[intent] hand-off insert failed:', error.message)
      return null
    }
  }
  return null
}

/**
 * Fill {whatsapp_link} in a reply to a comment. With no WhatsApp number to
 * link to, the placeholder is dropped and the rest of the reply goes out.
 */
export async function fillReplyLink(db: SupabaseClient, accountId: string, commentId: string, text: string): Promise<string> {
  if (!hasWaLink(text)) return text
  const settings = await loadIntentSettings(db, accountId)
  const phone = await resolveWaPhone(db, accountId, settings)
  if (!phone) return fillWaLink(text, null)
  const code = await createHandoff(db, accountId, commentId)
  return fillWaLink(text, code ? handoffUrl(phone, settings.message, code) : null)
}
