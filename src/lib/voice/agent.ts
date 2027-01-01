// Voice AI agent (roadmap #34A): answer WhatsApp calls with AI.
//
// When a call comes in and the workspace has the voice agent on, either
// answer at once ("always") or wait the set number of seconds and answer
// if no teammate picked up ("unanswered"). The call row is claimed first
// (ringing → connecting) so the AI and a teammate never both answer.

import { checkAiUse } from '@/lib/ai/controls-server'
import { logAiUsage } from '@/lib/ai/usage'
import type { SupabaseClient } from '@supabase/supabase-js'

import { loadAiConfig, ownKeysAllowed } from '@/lib/ai/config'
import { callAction, loadWaConnection } from '@/lib/calls/meta'
import { decrypt } from '@/lib/whatsapp/encryption'
import { explainRealtimeError, greetFirst, hangupRealtimeCall, startRealtimeCall } from './openai-realtime'
import { summarizeSdp } from './sdp-summary'

export const VOICES = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'] as const
export const MODELS = ['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'] as const

export interface VoiceSettings {
  enabled: boolean
  apiKey: string | null
  model: string
  voice: string
  answerMode: 'unanswered' | 'always'
  ringSeconds: number
  greeting: string | null
  instructions: string | null
}

export const SETTINGS_COLUMNS = 'enabled, api_key, model, voice, answer_mode, ring_seconds, greeting, instructions'

type Row = {
  enabled: boolean
  api_key: string | null
  model: string
  voice: string
  answer_mode: string
  ring_seconds: number
  greeting: string | null
  instructions: string | null
}

export function toSettings(row: Row | null): VoiceSettings | null {
  if (!row) return null
  let apiKey: string | null = null
  try {
    apiKey = row.api_key ? decrypt(row.api_key) : null
  } catch {
    apiKey = null
  }
  return {
    enabled: row.enabled,
    apiKey,
    model: row.model,
    voice: row.voice,
    answerMode: row.answer_mode === 'always' ? 'always' : 'unanswered',
    ringSeconds: Math.min(40, Math.max(5, row.ring_seconds || 20)),
    greeting: row.greeting,
    instructions: row.instructions,
  }
}

export async function loadVoiceSettings(db: SupabaseClient, accountId: string): Promise<VoiceSettings | null> {
  const { data } = await db.from('voice_agent_settings').select(SETTINGS_COLUMNS).eq('account_id', accountId).maybeSingle()
  return toSettings((data as Row | null) ?? null)
}

/** The spoken agent's instructions: the chat agent's, adapted for a phone call. */
export function buildInstructions(args: {
  businessName: string | null
  chatPrompt: string | null
  voiceInstructions: string | null
  greeting: string | null
  customerName: string | null
}): string {
  const business = args.businessName?.trim() || 'the business'
  const greeting =
    args.greeting?.trim() ||
    `Namaste! Thank you for calling ${business}. How can I help you today?`
  const parts = [
    `You are the voice assistant of ${business}, answering a WhatsApp voice call from a customer${args.customerName ? ` named ${args.customerName}` : ''}.`,
    `Start the call by saying: "${greeting}"`,
    'Speak naturally and briefly, one or two sentences at a time, like a friendly person on the phone.',
    'Reply in the language the caller uses. Hindi, Hinglish, English and other Indian languages are all fine; switch when they switch.',
    'Never invent prices, availability, policies or promises. If you don\u2019t know, say a teammate will call back or reply on WhatsApp.',
    'If the caller asks for a person, is upset, or wants something you can\u2019t do, say a teammate will call them back soon, confirm the best time, and end politely.',
    'Do not ask for card numbers, OTPs, passwords or bank details.',
  ]
  if (args.voiceInstructions?.trim()) parts.push(`Extra instructions for calls:\n${args.voiceInstructions.trim()}`)
  if (args.chatPrompt?.trim()) parts.push(`What you know about the business and how to help (from the chat assistant):\n${args.chatPrompt.trim()}`)
  return parts.join('\n\n').slice(0, 12000)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Called for every new inbound call. Never throws. Runs inside the
 * webhook's after() budget (60 s), so the wait is capped at 40 s.
 */
export async function maybeAnswerWithAi(db: SupabaseClient, accountId: string, callId: string): Promise<void> {
  try {
    const settings = await loadVoiceSettings(db, accountId)
    if (!settings?.enabled || !settings.apiKey) return
    // Runs on the workspace's own OpenAI key: needs the platform's permission (#80).
    if (!(await ownKeysAllowed(db, accountId))) return
    if (!(await checkAiUse(db, { accountId, feature: 'voice', channel: 'whatsapp_call' })).ok) return
    if (settings.answerMode === 'unanswered') await sleep(settings.ringSeconds * 1000)

    // Claim the call: only a call still ringing (no teammate answered).
    const { data: claimed } = await db
      .from('whatsapp_calls')
      .update({ status: 'connecting', ai_handled: true, ai_error: null })
      .eq('account_id', accountId)
      .eq('call_id', callId)
      .eq('status', 'ringing')
      .select('id, offer_sdp, customer_name')
      .maybeSingle()
    if (!claimed?.offer_sdp) return

    // Voice runs on the workspace's own OpenAI key; each AI-answered call is logged (#80).
    const logCall = (status: 'ok' | 'failed', error?: string, details?: Record<string, unknown>) =>
      logAiUsage(db, {
        accountId,
        conversationId: null,
        mode: 'voice',
        provider: 'openai',
        model: settings.model,
        usage: null,
        channel: 'whatsapp_call',
        status,
        error: error ?? null,
        details: { call_id: callId, ...(details ?? {}) },
      })
    const fail = async (message: string) => {
      await logCall('failed', message)
      await db
        .from('whatsapp_calls')
        .update({ status: 'ringing', ai_handled: false, ai_error: message.slice(0, 300) })
        .eq('id', claimed.id)
        .eq('status', 'connecting')
    }

    const conn = await loadWaConnection(db, accountId)
    if (!conn) return fail('WhatsApp is not connected.')

    const [{ data: account }, chat] = await Promise.all([
      db.from('accounts').select('name').eq('id', accountId).maybeSingle(),
      loadAiConfig(db, accountId, { requireActive: false }).catch(() => null),
    ])
    const instructions = buildInstructions({
      businessName: (account?.name as string | undefined) ?? null,
      chatPrompt: chat?.systemPrompt ?? null,
      voiceInstructions: settings.instructions,
      greeting: settings.greeting,
      customerName: (claimed.customer_name as string | null) ?? null,
    })

    let answer: { answerSdp: string; callId: string | null }
    try {
      answer = await startRealtimeCall({
        apiKey: settings.apiKey,
        offerSdp: claimed.offer_sdp as string,
        session: { model: settings.model, voice: settings.voice, instructions },
      })
    } catch (err) {
      return fail(explainRealtimeError(err))
    }

    try {
      await callAction(conn, callId, 'pre_accept', answer.answerSdp)
      await callAction(conn, callId, 'accept', answer.answerSdp)
    } catch (err) {
      if (answer.callId) await hangupRealtimeCall(settings.apiKey, answer.callId)
      return fail(err instanceof Error ? `WhatsApp refused the AI answer: ${err.message}` : 'WhatsApp refused the AI answer.')
    }

    // The AI speaks first, so WhatsApp gets audio straight away.
    const greeting = answer.callId ? await greetFirst(settings.apiKey, answer.callId) : 'no_call_id'

    await db
      .from('whatsapp_calls')
      .update({
        status: 'in_progress',
        ai_session_id: answer.callId,
        ai_debug: { offer: summarizeSdp(claimed.offer_sdp as string), answer: summarizeSdp(answer.answerSdp), greet: greeting },
        started_at: new Date().toISOString(),
        offer_sdp: null,
      })
      .eq('id', claimed.id)
    await logCall('ok', undefined, { session_id: answer.callId, voice: settings.voice })
  } catch (err) {
    console.error('[voice] answer failed:', err instanceof Error ? err.message : err)
  }
}

/** When WhatsApp ends a call the AI answered, end the AI session too. */
export async function endAiCall(db: SupabaseClient, accountId: string, aiSessionId: string | null): Promise<void> {
  if (!aiSessionId) return
  try {
    const settings = await loadVoiceSettings(db, accountId)
    if (settings?.apiKey) await hangupRealtimeCall(settings.apiKey, aiSessionId)
  } catch {
    // best effort
  }
}
