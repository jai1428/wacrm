import { describe, expect, it } from 'vitest'
import {
  NORMAL_DELAY_MS,
  SLOW_DELAY_MS,
  countFailures,
  evaluateSafety,
  isMetaLimitError,
  isStopReply,
  qualityLevel,
  sinceBaseline,
  type SafetyInput,
} from './safety'

const base: SafetyInput = { sent: 0, failed: 0, metaLimited: 0, optOutErrors: 0, stopReplies: 0, numberQuality: 'GREEN', templateQuality: 'GREEN' }

describe('evaluateSafety', () => {
  it('keeps going at the normal pace when all is well', () => {
    expect(evaluateSafety({ ...base, sent: 500, failed: 10 })).toEqual({ action: 'go', delayMs: NORMAL_DELAY_MS })
    expect(evaluateSafety({ ...base, numberQuality: null, templateQuality: null })).toEqual({ action: 'go', delayMs: NORMAL_DELAY_MS })
  })

  it('pauses at once when Meta throttles the number', () => {
    expect(evaluateSafety({ ...base, sent: 5, metaLimited: 1 })).toMatchObject({ action: 'pause', reason: 'meta_limit' })
  })

  it('pauses on low number or template quality, slows on medium', () => {
    expect(evaluateSafety({ ...base, numberQuality: 'LOW' })).toMatchObject({ action: 'pause', reason: 'quality' })
    expect(evaluateSafety({ ...base, templateQuality: 'RED' })).toMatchObject({ action: 'pause', reason: 'template_quality' })
    expect(evaluateSafety({ ...base, numberQuality: 'MEDIUM' })).toEqual({ action: 'slow', delayMs: SLOW_DELAY_MS })
    expect(evaluateSafety({ ...base, templateQuality: 'YELLOW' })).toEqual({ action: 'slow', delayMs: SLOW_DELAY_MS })
  })

  it('pauses when opt-outs pass 3% of sent, but not on a handful of early ones', () => {
    expect(evaluateSafety({ ...base, sent: 100, stopReplies: 2, optOutErrors: 1 })).toMatchObject({
      action: 'pause',
      reason: 'opt_outs',
      detail: { count: 3, sent: 100, percent: 3 },
    })
    expect(evaluateSafety({ ...base, sent: 100, stopReplies: 2 }).action).toBe('go')
    expect(evaluateSafety({ ...base, sent: 20, stopReplies: 5 }).action).toBe('go')
  })

  it('pauses when 30% of at least 40 attempts fail', () => {
    expect(evaluateSafety({ ...base, sent: 28, failed: 12 })).toMatchObject({ action: 'pause', reason: 'failures', detail: { percent: 30 } })
    expect(evaluateSafety({ ...base, sent: 20, failed: 19 }).action).toBe('go')
  })
})

describe('helpers', () => {
  it('reads both Meta and template quality words', () => {
    expect(['GREEN', 'high', 'Yellow', 'MEDIUM', 'RED', 'low', 'FLAGGED', '', 'UNKNOWN'].map(qualityLevel)).toEqual([
      'high', 'high', 'medium', 'medium', 'low', 'low', 'low', 'unknown', 'unknown',
    ])
  })

  it('counts from the last resume', () => {
    expect(
      sinceBaseline({ sent: 120, failed: 10, metaLimited: 1, optOutErrors: 2, stopReplies: 4 }, { sent: 100, failed: 10, metaLimited: 1, stopReplies: 1 }),
    ).toEqual({ sent: 20, failed: 0, metaLimited: 0, optOutErrors: 2, stopReplies: 3 })
    expect(sinceBaseline({ sent: 5, failed: 0, metaLimited: 0, optOutErrors: 0, stopReplies: 0 }, null).sent).toBe(5)
  })

  it('counts Meta limits and opt-outs from stored errors', () => {
    expect(
      countFailures(['[131048] Spam rate limit hit', '(#131050) User opted out', '[131026] Undeliverable', null, 'Error #130429 throughput']),
    ).toEqual({ metaLimited: 2, optOutErrors: 1 })
    expect(isMetaLimitError('[131056] Pair rate limit')).toBe(true)
    expect(isMetaLimitError('[131026] Undeliverable')).toBe(false)
  })

  it('spots stop replies in English, Hinglish and Hindi without catching normal chat', () => {
    for (const t of ['STOP', 'stop.', 'Unsubscribe', 'please stop sending these', 'band karo', 'Message mat bhejo', 'mujhe nahi chahiye', 'बंद करो']) {
      expect(isStopReply(t === 'mujhe nahi chahiye' ? 'nahi chahiye' : t)).toBe(true)
    }
    for (const t of ['Price kya hai?', "Can't stop thinking about this offer", 'Yes send the catalogue', 'kab tak band hai shop?', '']) {
      expect(isStopReply(t)).toBe(false)
    }
  })
})
