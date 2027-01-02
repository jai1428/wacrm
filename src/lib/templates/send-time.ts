/**
 * Best time to send, how often, and which template types start
 * conversations, worked out from `send_time_insights`.
 *
 * When the workspace has sent enough template messages, times are
 * ranked by reply rate (small samples pulled toward the average).
 * Before that, they are ranked by when customers write in.
 */

export interface SlotRow {
  /** 1 = Monday … 7 = Sunday */
  dow: number
  hour: number
  sent: number
  delivered: number
  read: number
  replied: number
  incoming: number
  people: number
}

export interface FrequencyRow {
  bucket: FrequencyBucket
  sent: number
  delivered: number
  replied: number
  optOuts: number
}

export interface KindRow {
  header: string
  quickReplies: boolean
  sent: number
  delivered: number
  replied: number
  conversations: number
}

export interface SendTimeData {
  days: number
  timeZone: string
  sends: number
  slots: SlotRow[]
  frequency: FrequencyRow[]
  kinds: KindRow[]
}

export type FrequencyBucket = '0' | '1' | '2-3' | '4-6' | '7+'
export const FREQUENCY_BUCKETS: FrequencyBucket[] = ['0', '1', '2-3', '4-6', '7+']
/** Messages already received in 30 days at the start of each bucket. */
const BUCKET_START: Record<FrequencyBucket, number> = { '0': 0, '1': 1, '2-3': 2, '4-6': 4, '7+': 7 }

export type Basis = 'replies' | 'activity' | 'none'

/** Delivered messages needed before times are ranked by replies. */
export const MIN_DELIVERED_FOR_REPLIES = 200
/** A window needs this many delivered messages to be suggested on replies. */
const MIN_WINDOW_DELIVERED = 15
/** Customer messages needed before times are ranked by activity. */
export const MIN_PEOPLE_FOR_ACTIVITY = 20
const PRIOR = 20

export interface SendWindow {
  dow: number
  /** Start hour; the window is two hours long. */
  hour: number
  /** How many times the average (reply rate or activity). */
  lift: number
}

export interface SlotScore {
  dow: number
  hour: number
  /** 0–1, for shading a heat map. */
  value: number
}

export interface TimeAdvice {
  basis: Basis
  windows: SendWindow[]
  grid: SlotScore[]
  /** Best weekdays and hours on their own. */
  bestDays: number[]
  bestHours: number[]
}

function slotKey(dow: number, hour: number) {
  return dow * 24 + hour
}

function byKey(slots: readonly SlotRow[]): Map<number, SlotRow> {
  return new Map(slots.map((s) => [slotKey(s.dow, s.hour), s]))
}

function empty(dow: number, hour: number): SlotRow {
  return { dow, hour, sent: 0, delivered: 0, read: 0, replied: 0, incoming: 0, people: 0 }
}

export function basisOf(slots: readonly SlotRow[]): Basis {
  const delivered = slots.reduce((a, s) => a + s.delivered, 0)
  if (delivered >= MIN_DELIVERED_FOR_REPLIES) return 'replies'
  const people = slots.reduce((a, s) => a + s.people, 0)
  return people >= MIN_PEOPLE_FOR_ACTIVITY ? 'activity' : 'none'
}

/** Score of each hour slot: smoothed reply rate, or share of customer activity. */
function scores(slots: readonly SlotRow[], basis: Basis): Map<number, number> {
  const map = byKey(slots)
  const out = new Map<number, number>()
  if (basis === 'replies') {
    const delivered = slots.reduce((a, s) => a + s.delivered, 0)
    const replied = slots.reduce((a, s) => a + s.replied, 0)
    const prior = delivered > 0 ? replied / delivered : 0
    for (let d = 1; d <= 7; d++)
      for (let h = 0; h < 24; h++) {
        const s = map.get(slotKey(d, h)) ?? empty(d, h)
        out.set(slotKey(d, h), (s.replied + PRIOR * prior) / (s.delivered + PRIOR))
      }
  } else {
    for (let d = 1; d <= 7; d++)
      for (let h = 0; h < 24; h++) out.set(slotKey(d, h), (map.get(slotKey(d, h)) ?? empty(d, h)).people)
  }
  return out
}

export function timeAdvice(slots: readonly SlotRow[], basis: Basis = basisOf(slots)): TimeAdvice {
  if (basis === 'none') return { basis, windows: [], grid: [], bestDays: [], bestHours: [] }
  const map = byKey(slots)
  const sc = scores(slots, basis)
  const values = [...sc.values()]
  const max = Math.max(...values, 0)
  const avg = values.reduce((a, v) => a + v, 0) / (values.length || 1)
  const grid: SlotScore[] = []
  for (let d = 1; d <= 7; d++)
    for (let h = 0; h < 24; h++) grid.push({ dow: d, hour: h, value: max > 0 ? (sc.get(slotKey(d, h)) ?? 0) / max : 0 })

  // Two-hour windows within a day.
  const candidates: (SendWindow & { score: number })[] = []
  for (let d = 1; d <= 7; d++)
    for (let h = 0; h < 23; h++) {
      const a = map.get(slotKey(d, h)) ?? empty(d, h)
      const b = map.get(slotKey(d, h + 1)) ?? empty(d, h + 1)
      if (basis === 'replies' && a.delivered + b.delivered < MIN_WINDOW_DELIVERED) continue
      if (basis === 'activity' && a.people + b.people === 0) continue
      const score = ((sc.get(slotKey(d, h)) ?? 0) + (sc.get(slotKey(d, h + 1)) ?? 0)) / 2
      candidates.push({ dow: d, hour: h, lift: avg > 0 ? Math.round((score / avg) * 10) / 10 : 1, score })
    }
  candidates.sort((x, y) => y.score - x.score || x.dow - y.dow || x.hour - y.hour)
  const windows: SendWindow[] = []
  for (const c of candidates) {
    if (windows.length >= 3) break
    if (c.lift < 1.1) break
    if (windows.some((w) => w.dow === c.dow && Math.abs(w.hour - c.hour) < 2)) continue
    windows.push({ dow: c.dow, hour: c.hour, lift: c.lift })
  }

  const dayScore = (d: number) => {
    const list = slots.filter((s) => s.dow === d)
    if (basis === 'replies') {
      const del = list.reduce((a, s) => a + s.delivered, 0)
      return del >= MIN_WINDOW_DELIVERED ? list.reduce((a, s) => a + s.replied, 0) / del : -1
    }
    return list.reduce((a, s) => a + s.people, 0)
  }
  const hourScore = (h: number) => {
    const list = slots.filter((s) => s.hour === h)
    if (basis === 'replies') {
      const del = list.reduce((a, s) => a + s.delivered, 0)
      return del >= MIN_WINDOW_DELIVERED ? list.reduce((a, s) => a + s.replied, 0) / del : -1
    }
    return list.reduce((a, s) => a + s.people, 0)
  }
  const top = (ids: number[], f: (n: number) => number, n: number) =>
    ids
      .map((i) => ({ i, v: f(i) }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v || a.i - b.i)
      .slice(0, n)
      .map((x) => x.i)

  return {
    basis,
    windows,
    grid,
    bestDays: top([1, 2, 3, 4, 5, 6, 7], dayScore, 2),
    bestHours: top([...Array(24).keys()], hourScore, 3),
  }
}

export type NowKind = 'good' | 'quiet' | 'ok'

/** Whether now (weekday and hour in the workspace time zone) is a good time. */
export function nowAdvice(advice: TimeAdvice, dow: number, hour: number): NowKind | null {
  if (advice.basis === 'none' || advice.grid.length === 0) return null
  if (advice.windows.some((w) => w.dow === dow && (w.hour === hour || w.hour + 1 === hour))) return 'good'
  const sorted = advice.grid.map((g) => g.value).sort((a, b) => a - b)
  const v = advice.grid.find((g) => g.dow === dow && g.hour === hour)?.value ?? 0
  const q75 = sorted[Math.floor(sorted.length * 0.75)]
  const q25 = sorted[Math.floor(sorted.length * 0.25)]
  if (v >= q75 && v > 0) return 'good'
  if (v <= q25) return 'quiet'
  return 'ok'
}

/** Weekday (1 = Monday) and hour now in a time zone. */
export function localDowHour(timeZone: string, at: Date = new Date()): { dow: number; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(at)
    const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon'
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24
    const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(wd) + 1 || 1
    return { dow, hour }
  } catch {
    const d = at.getUTCDay()
    return { dow: d === 0 ? 7 : d, hour: at.getUTCHours() }
  }
}

export interface FrequencyAdvice {
  /** Marketing messages per contact per 30 days before opt-outs rise; null when not known. */
  limit: number | null
  baseline: number
  rows: (FrequencyRow & { optOutRate: number; replyRate: number })[]
}

const MIN_BUCKET = 20

export function frequencyAdvice(rows: readonly FrequencyRow[]): FrequencyAdvice {
  const ordered = FREQUENCY_BUCKETS.map((b) => rows.find((r) => r.bucket === b)).filter((r): r is FrequencyRow => !!r)
  const withRates = ordered.map((r) => ({
    ...r,
    optOutRate: r.sent > 0 ? r.optOuts / r.sent : 0,
    replyRate: r.delivered > 0 ? r.replied / r.delivered : 0,
  }))
  const first = withRates.find((r) => r.sent >= MIN_BUCKET)
  if (!first) return { limit: null, baseline: 0, rows: withRates }
  const baseline = first.optOutRate
  let limit: number | null = null
  for (const r of withRates) {
    if (r === first || r.sent < MIN_BUCKET) continue
    if (r.optOutRate >= Math.max(baseline * 2, baseline + 0.01)) {
      // Opt-outs rise from this many earlier messages: stay below it.
      limit = Math.max(1, BUCKET_START[r.bucket])
      break
    }
  }
  return { limit, baseline, rows: withRates }
}

export type KindKey = 'none' | 'text' | 'image' | 'video' | 'document'

export interface KindStat extends KindRow {
  replyRate: number
  conversationRate: number
}

export function kindStats(rows: readonly KindRow[]): { list: KindStat[]; best: KindStat | null } {
  const list = rows.map((r) => ({
    ...r,
    replyRate: r.delivered > 0 ? r.replied / r.delivered : 0,
    conversationRate: r.delivered > 0 ? r.conversations / r.delivered : 0,
  }))
  const eligible = list.filter((k) => k.delivered >= 30)
  const best = eligible.length >= 2 ? [...eligible].sort((a, b) => b.conversationRate - a.conversationRate)[0] : null
  return { list, best }
}

export function parseSendTime(raw: unknown): SendTimeData | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.slots)) return null
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : [])
  return {
    days: n(o.days),
    timeZone: String(o.timeZone ?? 'UTC'),
    sends: n(o.sends),
    slots: arr(o.slots).map((s) => ({
      dow: n(s.dow), hour: n(s.hour), sent: n(s.sent), delivered: n(s.delivered), read: n(s.read),
      replied: n(s.replied), incoming: n(s.incoming), people: n(s.people),
    })),
    frequency: arr(o.frequency)
      .filter((f) => FREQUENCY_BUCKETS.includes(String(f.bucket) as FrequencyBucket))
      .map((f) => ({ bucket: String(f.bucket) as FrequencyBucket, sent: n(f.sent), delivered: n(f.delivered), replied: n(f.replied), optOuts: n(f.optOuts) })),
    kinds: arr(o.kinds).map((k) => ({
      header: String(k.header ?? 'none'), quickReplies: k.quickReplies === true, sent: n(k.sent), delivered: n(k.delivered),
      replied: n(k.replied), conversations: n(k.conversations),
    })),
  }
}
