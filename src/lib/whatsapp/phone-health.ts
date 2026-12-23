export type QualityRating = 'GREEN' | 'YELLOW' | 'RED' | 'UNKNOWN'

export type MessagingLimit =
  | { kind: 'tier'; perDay: number }
  | { kind: 'unlimited' }

export interface PhoneHealth {
  state: 'connected' | 'disconnected' | 'unavailable'
  displayPhoneNumber: string | null
  quality: QualityRating
  limit: MessagingLimit | null
}

export function parseQualityRating(raw: string | null | undefined): QualityRating {
  const value = (raw ?? '').toUpperCase()
  return value === 'GREEN' || value === 'YELLOW' || value === 'RED' ? value : 'UNKNOWN'
}

export function parseMessagingLimit(raw: string | null | undefined): MessagingLimit | null {
  if (!raw) return null
  const value = raw.toUpperCase()
  if (value.includes('UNLIMITED')) return { kind: 'unlimited' }
  const match = /^TIER_(\d+)(K)?$/.exec(value)
  if (!match) return null
  const perDay = Number(match[1]) * (match[2] ? 1000 : 1)
  return Number.isFinite(perDay) && perDay > 0 ? { kind: 'tier', perDay } : null
}

export interface DailyHeadroom {
  /** Meta's daily limit, or null when unlimited or unknown. */
  perDay: number | null
  /** People already reached with templates in the last 24 hours. */
  used: number
  /** How many more people can be reached today, or null when there is no known cap. */
  left: number | null
  /** How many of this broadcast's recipients go past today's limit. */
  over: number
}

/**
 * Today's room under Meta's messaging limit for a broadcast of `reach`
 * people. Meta counts unique people per rolling 24 hours; recipients
 * already messaged today don't count twice, which this can't see, so it
 * leans towards warning early.
 */
export function dailyHeadroom(
  limit: MessagingLimit | null,
  used: number | null,
  reach: number,
): DailyHeadroom {
  const usedSafe = Math.max(0, used ?? 0)
  if (!limit || limit.kind === 'unlimited') {
    return { perDay: null, used: usedSafe, left: null, over: 0 }
  }
  const left = Math.max(0, limit.perDay - usedSafe)
  return { perDay: limit.perDay, used: usedSafe, left, over: Math.max(0, reach - left) }
}
