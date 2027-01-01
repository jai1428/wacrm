/**
 * Report periods (roadmap #73): whole days in the viewer's time zone.
 * Dates are plain 'YYYY-MM-DD' strings so they go straight to the
 * report functions, which work out the time-zone boundaries.
 */

export const PERIOD_PRESETS = ['today', '7d', '30d', 'thisMonth', 'lastMonth', '90d', 'custom'] as const
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]
export const DEFAULT_PRESET: PeriodPreset = '30d'

/** The longest period the report functions accept, in days. */
export const MAX_PERIOD_DAYS = 366

export interface Period {
  preset: PeriodPreset
  from: string
  to: string
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

function toDate(s: string): Date {
  return new Date(`${s}T00:00:00Z`)
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addDays(s: string, days: number): string {
  const d = toDate(s)
  d.setUTCDate(d.getUTCDate() + days)
  return fmt(d)
}

/** Days from `from` to `to`, both included. */
export function periodDays(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000) + 1
}

export function isDateString(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE.test(s)) return false
  const d = toDate(s)
  // "2026-13-01" isn't a date; it must not throw either.
  return !Number.isNaN(d.getTime()) && fmt(d) === s
}

/** Today's date in a time zone (the browser's when none is given). */
export function todayIn(timeZone?: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now)
  } catch {
    return fmt(now)
  }
}

export function isPreset(v: unknown): v is PeriodPreset {
  return typeof v === 'string' && (PERIOD_PRESETS as readonly string[]).includes(v)
}

/** The dates a preset covers, counted back from today. */
export function presetPeriod(preset: Exclude<PeriodPreset, 'custom'>, today: string): Period {
  const month = today.slice(0, 7)
  switch (preset) {
    case 'today':
      return { preset, from: today, to: today }
    case '7d':
      return { preset, from: addDays(today, -6), to: today }
    case '90d':
      return { preset, from: addDays(today, -89), to: today }
    case 'thisMonth':
      return { preset, from: `${month}-01`, to: today }
    case 'lastMonth': {
      const lastDay = addDays(`${month}-01`, -1)
      return { preset, from: `${lastDay.slice(0, 7)}-01`, to: lastDay }
    }
    case '30d':
    default:
      return { preset: '30d', from: addDays(today, -29), to: today }
  }
}

/**
 * A custom period, or null when it can't be used: a bad date, the end
 * before the start, in the future, or longer than a year.
 */
export function customPeriod(from: unknown, to: unknown, today: string): Period | null {
  if (!isDateString(from) || !isDateString(to)) return null
  if (from > to || to > today) return null
  if (periodDays(from, to) > MAX_PERIOD_DAYS) return null
  return { preset: 'custom', from, to }
}

/** The period in a Reports URL (?period=30d, or ?from=…&to=…). */
export function periodFromParams(params: URLSearchParams, today: string): Period {
  const preset = params.get('period')
  if (preset === 'custom' || (!preset && params.get('from'))) {
    const custom = customPeriod(params.get('from'), params.get('to'), today)
    if (custom) return custom
  }
  if (isPreset(preset) && preset !== 'custom') return presetPeriod(preset, today)
  return presetPeriod(DEFAULT_PRESET as Exclude<PeriodPreset, 'custom'>, today)
}

export function periodParams(p: Period): Record<string, string> {
  return p.preset === 'custom' ? { period: 'custom', from: p.from, to: p.to } : { period: p.preset }
}

/** The same number of days just before the period. */
export function previousPeriod(p: Pick<Period, 'from' | 'to'>): { from: string; to: string } {
  const days = periodDays(p.from, p.to)
  return { from: addDays(p.from, -days), to: addDays(p.from, -1) }
}

/** The same dates one year earlier (29 Feb becomes 28 Feb). */
export function sameLastYear(p: Pick<Period, 'from' | 'to'>): { from: string; to: string } {
  const shift = (s: string) => {
    const y = Number(s.slice(0, 4)) - 1
    const md = s.slice(5)
    return md === '02-29' ? `${y}-02-28` : `${y}-${md}`
  }
  return { from: shift(p.from), to: shift(p.to) }
}
