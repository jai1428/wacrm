// Broadcast safety (roadmap #63): watch a broadcast while it sends and pause
// it before it hurts the number. Pure rules; the server module gathers the
// numbers and acts on the verdict.

import { failureCode } from '@/lib/broadcast-results'

/** Meta is throttling the number for spam or sending too fast. */
export const META_LIMIT_CODES = new Set([131048, 131056, 130429, 80007])
/** The person turned off marketing messages from businesses. */
export const OPT_OUT_CODE = 131050

export type PauseReason = 'meta_limit' | 'quality' | 'template_quality' | 'opt_outs' | 'failures'
export const PAUSE_REASONS: readonly PauseReason[] = ['meta_limit', 'quality', 'template_quality', 'opt_outs', 'failures']

/** Normal pace (between batches of 10) and the slower pace when quality is medium. */
export const NORMAL_DELAY_MS = 1000
export const SLOW_DELAY_MS = 4000

/** Opt-outs (stop replies + Meta opt-out errors) as a share of sent, once at least MIN_SENT went out. */
export const OPT_OUT_PAUSE_RATE = 0.03
export const OPT_OUT_MIN_SENT = 30
export const OPT_OUT_MIN_COUNT = 3
/** Failures as a share of attempts, once at least MIN_ATTEMPTS were tried. */
export const FAILURE_PAUSE_RATE = 0.3
export const FAILURE_MIN_ATTEMPTS = 40

export interface SafetyStats {
  sent: number
  failed: number
  /** Failures Meta reported as spam or rate limits. */
  metaLimited: number
  /** Failures because the person opted out of marketing (131050). */
  optOutErrors: number
  /** Replies asking to stop since the broadcast started. */
  stopReplies: number
}

export interface SafetyInput extends SafetyStats {
  /** GREEN / YELLOW / RED, or Meta's HIGH / MEDIUM / LOW; null when unknown. */
  numberQuality: string | null
  templateQuality: string | null
}

export type SafetyVerdict =
  | { action: 'go'; delayMs: number }
  | { action: 'slow'; delayMs: number }
  | { action: 'pause'; reason: PauseReason; detail: Record<string, number | string> }

type Level = 'high' | 'medium' | 'low' | 'unknown'

export function qualityLevel(raw: string | null | undefined): Level {
  const v = (raw ?? '').trim().toUpperCase()
  if (v === 'GREEN' || v === 'HIGH') return 'high'
  if (v === 'YELLOW' || v === 'MEDIUM') return 'medium'
  if (v === 'RED' || v === 'LOW' || v === 'FLAGGED') return 'low'
  return 'unknown'
}

/** Counts since the last resume: current totals minus the totals saved when it resumed. */
export function sinceBaseline(now: SafetyStats, baseline: Partial<SafetyStats> | null | undefined): SafetyStats {
  const b = baseline ?? {}
  const d = (k: keyof SafetyStats) => Math.max(0, now[k] - (Number(b[k]) || 0))
  return { sent: d('sent'), failed: d('failed'), metaLimited: d('metaLimited'), optOutErrors: d('optOutErrors'), stopReplies: d('stopReplies') }
}

/** What to do before the next batch. Order matters: the most urgent reason wins. */
export function evaluateSafety(input: SafetyInput): SafetyVerdict {
  if (input.metaLimited > 0) {
    return { action: 'pause', reason: 'meta_limit', detail: { count: input.metaLimited } }
  }
  const number = qualityLevel(input.numberQuality)
  if (number === 'low') {
    return { action: 'pause', reason: 'quality', detail: { quality: String(input.numberQuality) } }
  }
  if (qualityLevel(input.templateQuality) === 'low') {
    return { action: 'pause', reason: 'template_quality', detail: { quality: String(input.templateQuality) } }
  }
  const optOuts = input.stopReplies + input.optOutErrors
  if (input.sent >= OPT_OUT_MIN_SENT && optOuts >= OPT_OUT_MIN_COUNT && optOuts / input.sent >= OPT_OUT_PAUSE_RATE) {
    return {
      action: 'pause',
      reason: 'opt_outs',
      detail: { count: optOuts, sent: input.sent, percent: Math.round((optOuts / input.sent) * 1000) / 10 },
    }
  }
  const attempts = input.sent + input.failed
  if (attempts >= FAILURE_MIN_ATTEMPTS && input.failed / attempts >= FAILURE_PAUSE_RATE) {
    return {
      action: 'pause',
      reason: 'failures',
      detail: { count: input.failed, attempts, percent: Math.round((input.failed / attempts) * 1000) / 10 },
    }
  }
  if (number === 'medium' || qualityLevel(input.templateQuality) === 'medium') {
    return { action: 'slow', delayMs: SLOW_DELAY_MS }
  }
  return { action: 'go', delayMs: NORMAL_DELAY_MS }
}

/** Counts a broadcast's failures by kind from the stored error messages. */
export function countFailures(messages: (string | null)[]): Pick<SafetyStats, 'metaLimited' | 'optOutErrors'> {
  let metaLimited = 0
  let optOutErrors = 0
  for (const m of messages) {
    const code = failureCode(m)
    if (code === null) continue
    if (META_LIMIT_CODES.has(code)) metaLimited++
    else if (code === OPT_OUT_CODE) optOutErrors++
  }
  return { metaLimited, optOutErrors }
}

const STOP_PATTERN =
  /^\s*(stop|stop all|unsubscribe|opt ?out|remove me|block|band karo|band kar do|mat bhejo|message mat bhejo|msg mat bhejo|nahi chahiye|bas karo|रोको|बंद करो|मत भेजो)\s*[.!]*\s*$|\b(stop (sending|messaging)|don'?t (message|text|send)|unsubscribe me|remove my number|mat bheje?n?|band kar(o| do)|spam (mat|na) karo)\b/i

/** True when a customer's reply asks the business to stop messaging. */
export function isStopReply(text: string | null | undefined): boolean {
  if (!text) return false
  return STOP_PATTERN.test(text.trim().slice(0, 200))
}

/** Meta error code returned by a send that should stop the rest of the batch. */
export function isMetaLimitError(message: string | null | undefined): boolean {
  const code = failureCode(message)
  return code !== null && META_LIMIT_CODES.has(code)
}
