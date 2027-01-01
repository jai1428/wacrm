// Broadcast safety (roadmap #63), server side: gather a broadcast's numbers,
// ask the rules what to do before the next batch, and pause it (with a
// notification to owners and admins) when they say so.

import type { SupabaseClient } from '@supabase/supabase-js'

import { decrypt } from '@/lib/whatsapp/encryption'
import { getNumberProfile } from '@/lib/whatsapp/number-tools'
import {
  countFailures,
  evaluateSafety,
  isStopReply,
  sinceBaseline,
  type PauseReason,
  type SafetyStats,
  type SafetyVerdict,
} from './safety'

/** Read the number's quality from Meta at most this often per broadcast. */
const QUALITY_TTL_MS = 5 * 60_000
const MAX_FAILED_SCAN = 5000
const MAX_REPLIED_SCAN = 1000

interface BroadcastRow {
  id: string
  account_id: string
  name: string
  status: string
  template_name: string
  template_language: string | null
  sent_count: number | null
  failed_count: number | null
  created_at: string
  safety_baseline: Partial<SafetyStats> | null
  number_quality: string | null
  number_quality_at: string | null
}

const COLUMNS =
  'id, account_id, name, status, template_name, template_language, sent_count, failed_count, created_at, safety_baseline, number_quality, number_quality_at'

export type GuardResult =
  | { paused: false; delayMs: number; verdict: SafetyVerdict }
  | { paused: true; reason: PauseReason | 'already'; detail?: Record<string, number | string> }

async function loadBroadcast(db: SupabaseClient, accountId: string, broadcastId: string) {
  const { data } = await db.from('broadcasts').select(COLUMNS).eq('id', broadcastId).eq('account_id', accountId).maybeSingle()
  return (data as BroadcastRow | null) ?? null
}

/** Totals for the whole broadcast so far. */
export async function loadSafetyStats(db: SupabaseClient, b: BroadcastRow): Promise<SafetyStats> {
  const [{ data: failed }, { data: replied }, { count: sent }] = await Promise.all([
    db.from('broadcast_recipients').select('error_message').eq('broadcast_id', b.id).eq('status', 'failed').limit(MAX_FAILED_SCAN),
    db.from('broadcast_recipients').select('contact_id').eq('broadcast_id', b.id).eq('status', 'replied').limit(MAX_REPLIED_SCAN),
    db.from('broadcast_recipients').select('id', { count: 'exact', head: true }).eq('broadcast_id', b.id).in('status', ['sent', 'delivered', 'read', 'replied']),
  ])
  const failures = countFailures(((failed ?? []) as { error_message: string | null }[]).map((r) => r.error_message))

  let stopReplies = 0
  const contactIds = [...new Set(((replied ?? []) as { contact_id: string }[]).map((r) => r.contact_id))]
  if (contactIds.length) {
    const { data: convs } = await db.from('conversations').select('id, contact_id').eq('account_id', b.account_id).in('contact_id', contactIds)
    const convIds = ((convs ?? []) as { id: string }[]).map((c) => c.id)
    if (convIds.length) {
      const { data: msgs } = await db
        .from('messages')
        .select('conversation_id, content_text')
        .in('conversation_id', convIds)
        .eq('sender_type', 'customer')
        .gte('created_at', b.created_at)
        .limit(5000)
      const stopped = new Set<string>()
      for (const m of (msgs ?? []) as { conversation_id: string; content_text: string | null }[]) {
        if (isStopReply(m.content_text)) stopped.add(m.conversation_id)
      }
      stopReplies = stopped.size
    }
  }

  return {
    sent: sent ?? b.sent_count ?? 0,
    failed: ((failed ?? []) as unknown[]).length || (b.failed_count ?? 0),
    metaLimited: failures.metaLimited,
    optOutErrors: failures.optOutErrors,
    stopReplies,
  }
}

async function numberQuality(db: SupabaseClient, b: BroadcastRow): Promise<string | null> {
  const fresh = b.number_quality_at && Date.now() - new Date(b.number_quality_at).getTime() < QUALITY_TTL_MS
  if (fresh) return b.number_quality
  try {
    const { data: cfg } = await db.from('whatsapp_config').select('phone_number_id, access_token').eq('account_id', b.account_id).maybeSingle()
    if (!cfg?.phone_number_id || !cfg.access_token) return b.number_quality
    const profile = await getNumberProfile({ phoneNumberId: String(cfg.phone_number_id), token: decrypt(String(cfg.access_token)) })
    const quality = profile.quality ?? null
    await db.from('broadcasts').update({ number_quality: quality, number_quality_at: new Date().toISOString() }).eq('id', b.id)
    return quality
  } catch {
    // Meta unreachable: keep the last known rating rather than blocking the send.
    return b.number_quality
  }
}

async function templateQuality(db: SupabaseClient, b: BroadcastRow): Promise<string | null> {
  let q = db.from('message_templates').select('quality_score').eq('account_id', b.account_id).eq('name', b.template_name)
  if (b.template_language) q = q.eq('language', b.template_language)
  const { data } = await q.limit(1).maybeSingle()
  return (data?.quality_score as string | null | undefined) ?? null
}

async function pause(db: SupabaseClient, b: BroadcastRow, reason: PauseReason, detail: Record<string, number | string>) {
  const now = new Date().toISOString()
  const { data: updated } = await db
    .from('broadcasts')
    .update({ status: 'paused', paused_at: now, pause_reason: reason, pause_detail: detail, updated_at: now })
    .eq('id', b.id)
    .in('status', ['sending', 'scheduled'])
    .select('id')
  // Someone else paused it first: don't notify twice.
  if (!updated || updated.length === 0) return

  const { data: admins } = await db.from('profiles').select('user_id').eq('account_id', b.account_id).in('account_role', ['owner', 'admin'])
  const rows = ((admins ?? []) as { user_id: string }[]).map((a) => ({
    account_id: b.account_id,
    user_id: a.user_id,
    type: 'broadcast_paused',
    title: `Broadcast "${b.name}" was paused`,
    body: PAUSE_NOTE[reason],
  }))
  await Promise.all([
    rows.length ? db.from('notifications').insert(rows) : Promise.resolve(),
    db.from('activity_log').insert({
      account_id: b.account_id,
      actor_user_id: null,
      action: 'paused',
      entity_type: 'broadcast',
      entity_id: b.id,
      entity_label: b.name,
      details: { reason, ...detail },
    }),
  ])
}

/** One line for the notification; the broadcast page explains more. */
export const PAUSE_NOTE: Record<PauseReason, string> = {
  meta_limit: 'Meta is limiting your number for sending too many messages or getting spam reports. Open the broadcast to see what to do.',
  quality: "Your number's quality rating dropped to low. Open the broadcast to see what to do before resuming.",
  template_quality: "This template's quality is low, so more sends could get it paused by Meta. Open the broadcast to see what to do.",
  opt_outs: 'Many people asked you to stop or turned off your messages. Open the broadcast to see what to do.',
  failures: 'Many messages are failing. Open the broadcast to see why before resuming.',
}

/**
 * Call before sending each batch of a broadcast. Returns how long to wait
 * before the batch after it, or that the broadcast is (now) paused.
 */
export async function guardBroadcast(db: SupabaseClient, accountId: string, broadcastId: string): Promise<GuardResult> {
  const b = await loadBroadcast(db, accountId, broadcastId)
  if (!b) return { paused: false, delayMs: 1000, verdict: { action: 'go', delayMs: 1000 } }
  if (b.status === 'paused') return { paused: true, reason: 'already' }

  const [totals, nq, tq] = await Promise.all([loadSafetyStats(db, b), numberQuality(db, b), templateQuality(db, b)])
  const verdict = evaluateSafety({ ...sinceBaseline(totals, b.safety_baseline), numberQuality: nq, templateQuality: tq })
  if (verdict.action === 'pause') {
    await pause(db, b, verdict.reason, verdict.detail)
    return { paused: true, reason: verdict.reason, detail: verdict.detail }
  }
  return { paused: false, delayMs: verdict.delayMs, verdict }
}

/**
 * Resume a paused broadcast: back to sending, with today's totals as the new
 * starting point so only what happens from here counts. Returns false when it
 * wasn't paused.
 */
export async function resumePausedBroadcast(db: SupabaseClient, accountId: string, broadcastId: string, actorUserId: string): Promise<boolean> {
  const b = await loadBroadcast(db, accountId, broadcastId)
  if (!b || b.status !== 'paused') return false
  const totals = await loadSafetyStats(db, b)
  const now = new Date().toISOString()
  const { data: updated } = await db
    .from('broadcasts')
    .update({ status: 'sending', resumed_at: now, safety_baseline: totals, number_quality_at: null, updated_at: now })
    .eq('id', b.id)
    .eq('status', 'paused')
    .select('id')
  if (!updated || updated.length === 0) return false
  await db.from('activity_log').insert({
    account_id: b.account_id,
    actor_user_id: actorUserId,
    action: 'resumed',
    entity_type: 'broadcast',
    entity_id: b.id,
    entity_label: b.name,
    details: {},
  })
  return true
}
