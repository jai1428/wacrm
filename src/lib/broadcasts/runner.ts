/**
 * Server-side broadcast sending (migration 128).
 *
 * The runner is called every minute. It picks server broadcasts that
 * are due (scheduled for now or earlier) or still have recipients
 * waiting, takes the delivery lock, sends a slice of recipients and
 * lets the lock go, until its time budget is used up. The same lock,
 * safety checks and pause as Resume apply, because it reuses them.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

import { BroadcastError, deliverBroadcast, finalizeBroadcastStatus } from '@/lib/whatsapp/broadcast-core'
import {
  claimBroadcastDelivery,
  markBroadcastSending,
  planBroadcastResume,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume'
import { chunk } from '@/lib/supabase/paged-query'

/** Recipients sent per slice, so one slice always finishes well inside the time budget. */
export const SLICE_SIZE = 200

export interface DueBroadcast {
  id: string
  account_id: string
  status: string
  scheduled_at: string | null
}

export interface RunResult {
  broadcasts: number
  slices: number
  failedToStart: number
}

/** Server broadcasts that need work now, oldest first. */
export async function findDueBroadcasts(db: SupabaseClient, now: Date, limit = 10): Promise<DueBroadcast[]> {
  const nowIso = now.toISOString()
  // Locked ones are skipped when the lock can't be taken (runBroadcastSlice → 'busy').
  const { data, error } = await db
    .from('broadcasts')
    .select('id, account_id, status, scheduled_at')
    .eq('send_mode', 'server')
    .or(`and(status.eq.scheduled,scheduled_at.lte.${nowIso}),status.eq.sending`)
    .order('scheduled_at', { ascending: true, nullsFirst: true })
    .order('created_at', { ascending: true })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as DueBroadcast[]
}

/**
 * When a broadcast can't start at all (WhatsApp not connected, the
 * template is broken), its waiting recipients are marked failed with
 * the reason, so the broadcast ends as failed instead of waiting forever.
 */
async function failWaitingRecipients(db: SupabaseClient, broadcastId: string, reason: string) {
  const { data } = await db
    .from('broadcast_recipients')
    .select('id')
    .eq('broadcast_id', broadcastId)
    .eq('status', 'pending')
    .limit(10000)
  const ids = (data ?? []).map((r: { id: string }) => r.id)
  for (const part of chunk(ids)) {
    await db.from('broadcast_recipients').update({ status: 'failed', error_message: reason.slice(0, 300) }).in('id', part)
  }
  await db.from('broadcasts').update({ status: 'sending' }).eq('id', broadcastId).eq('status', 'scheduled')
  await finalizeBroadcastStatus(db, broadcastId)
}

/** Sends one slice of one broadcast: 'busy' when another run holds it, 'done' when nothing was left. */
export async function runBroadcastSlice(db: SupabaseClient, b: DueBroadcast, sliceSize = SLICE_SIZE): Promise<'sent' | 'busy' | 'done' | 'failed'> {
  const claimed = await claimBroadcastDelivery(db, b.account_id, b.id)
  if (!claimed) return 'busy'
  try {
    let planned
    try {
      planned = await planBroadcastResume(db, b.account_id, b.id, 'pending')
    } catch (err) {
      if (err instanceof BroadcastError && err.code === 'nothing_to_resume') {
        await db.from('broadcasts').update({ status: 'sending' }).eq('id', b.id).eq('status', 'scheduled')
        await finalizeBroadcastStatus(db, b.id)
        return 'done'
      }
      if (err instanceof BroadcastError && err.code !== 'internal') {
        await failWaitingRecipients(db, b.id, err.message)
        return 'failed'
      }
      throw err
    }
    const plan = { ...planned.plan, planned: planned.plan.planned.slice(0, sliceSize) }
    await markBroadcastSending(db, b.id)
    await deliverBroadcast(db, plan)
    return 'sent'
  } finally {
    await releaseBroadcastDelivery(db, b.id)
  }
}

/** Works through due broadcasts until the time budget is used up. */
export async function runDueBroadcasts(
  db: SupabaseClient,
  opts: {
    budgetMs: number
    now?: () => Date
    sliceSize?: number
    /** For tests. */
    find?: typeof findDueBroadcasts
    slice?: typeof runBroadcastSlice
  },
): Promise<RunResult> {
  const now = opts.now ?? (() => new Date())
  const find = opts.find ?? findDueBroadcasts
  const runSlice = opts.slice ?? runBroadcastSlice
  const started = now().getTime()
  const result: RunResult = { broadcasts: 0, slices: 0, failedToStart: 0 }
  const seen = new Set<string>()
  while (now().getTime() - started < opts.budgetMs) {
    const due = await find(db, now())
    let worked = false
    for (const b of due) {
      if (now().getTime() - started >= opts.budgetMs) break
      let outcome: Awaited<ReturnType<typeof runBroadcastSlice>>
      try {
        outcome = await runSlice(db, b, opts.sliceSize)
      } catch (err) {
        console.error('[broadcast runner] slice failed:', b.id, err instanceof Error ? err.message : err)
        await finalizeBroadcastStatus(db, b.id).catch(() => {})
        continue
      }
      if (outcome === 'busy') continue
      if (!seen.has(b.id)) {
        seen.add(b.id)
        result.broadcasts++
      }
      if (outcome === 'failed') result.failedToStart++
      if (outcome === 'sent') result.slices++
      worked = true
    }
    if (!worked) break
  }
  return result
}
