/**
 * Template performance: scores, ranks and comparisons worked out from
 * the per-template counts that `template_performance` returns.
 *
 * Rates use the messages that reached people (delivered) as the base.
 * Small samples are pulled towards the workspace's own average so a
 * template sent to 12 people does not top the list by luck, and a
 * template needs MIN_DELIVERED delivered messages before it gets a
 * score at all.
 */

export interface TemplateStatRow {
  name: string
  language: string | null
  templateId: string | null
  category: string | null
  headerType: string | null
  buttons: string[]
  bodyLength: number
  quality: string | null
  status: string | null
  sent: number
  failed: number
  delivered: number
  read: number
  replied: number
  clicked: number
  optOuts: number
  converted: number
  charged: number | null
  costInr: number | null
}

export interface TemplatePerformanceData {
  from: string
  to: string
  timeZone: string
  showCost: boolean
  templates: TemplateStatRow[]
}

export type Grade = 'excellent' | 'good' | 'fair' | 'poor'
export type TemplateKind = 'text' | 'image' | 'video' | 'document' | 'textHeader'
export type LengthBucket = 'short' | 'medium' | 'long'

export interface Rates {
  delivery: number
  read: number
  reply: number
  click: number | null
  conversion: number
  optOut: number
}

export interface ScoredTemplate extends TemplateStatRow {
  key: string
  rates: Rates
  /** 0–100, or null when too few messages were delivered. */
  score: number | null
  grade: Grade | null
  rank: number | null
  kind: TemplateKind
  length: LengthBucket
  hasQuickReplies: boolean
  costPerReply: number | null
  costPerMessage: number | null
}

export const MIN_DELIVERED = 30
/** How many messages of "average" each template starts with. */
const PRIOR_WEIGHT = 20
/** Rates that earn full marks. */
const FULL_REPLY = 0.25
const FULL_CLICK = 0.15
const FULL_CONVERSION = 0.1

export function templateKey(r: Pick<TemplateStatRow, 'name' | 'language'>): string {
  return `${r.name}::${r.language ?? ''}`
}

function ratio(a: number, b: number): number {
  return b > 0 ? a / b : 0
}

export function templateKind(headerType: string | null | undefined): TemplateKind {
  switch ((headerType ?? '').toLowerCase()) {
    case 'image':
      return 'image'
    case 'video':
      return 'video'
    case 'document':
      return 'document'
    case 'text':
      return 'textHeader'
    default:
      return 'text'
  }
}

export function lengthBucket(chars: number): LengthBucket {
  if (chars <= 160) return 'short'
  if (chars <= 500) return 'medium'
  return 'long'
}

export function gradeOf(score: number): Grade {
  if (score >= 80) return 'excellent'
  if (score >= 60) return 'good'
  if (score >= 40) return 'fair'
  return 'poor'
}

function smoothed(hits: number, base: number, prior: number): number {
  return (hits + PRIOR_WEIGHT * prior) / (base + PRIOR_WEIGHT)
}

function cap(x: number): number {
  return Math.max(0, Math.min(1, x))
}

interface Averages {
  delivery: number
  read: number
  reply: number
  click: number
  conversion: number
  optOut: number
}

export function averages(rows: readonly TemplateStatRow[]): Averages {
  const t = rows.reduce(
    (a, r) => ({
      sent: a.sent + r.sent,
      delivered: a.delivered + r.delivered,
      read: a.read + r.read,
      replied: a.replied + r.replied,
      clicked: a.clicked + (r.buttons.includes('QUICK_REPLY') ? r.clicked : 0),
      clickBase: a.clickBase + (r.buttons.includes('QUICK_REPLY') ? r.delivered : 0),
      converted: a.converted + r.converted,
      optOuts: a.optOuts + r.optOuts,
    }),
    { sent: 0, delivered: 0, read: 0, replied: 0, clicked: 0, clickBase: 0, converted: 0, optOuts: 0 },
  )
  return {
    delivery: ratio(t.delivered, t.sent),
    read: ratio(t.read, t.delivered),
    reply: ratio(t.replied, t.delivered),
    click: ratio(t.clicked, t.clickBase),
    conversion: ratio(t.converted, t.delivered),
    optOut: ratio(t.optOuts, t.delivered),
  }
}

/**
 * Score out of 100: delivery 10, read 15, replies 35, button taps 15
 * (replies get these points when the template has no quick-reply
 * buttons) and conversions 25, minus up to 25 for opt-outs.
 */
export function scoreOf(r: TemplateStatRow, avg: Averages): number | null {
  if (r.delivered < MIN_DELIVERED) return null
  const delivery = smoothed(r.delivered, r.sent, avg.delivery)
  const read = smoothed(r.read, r.delivered, avg.read)
  const reply = smoothed(r.replied, r.delivered, avg.reply)
  const conversion = smoothed(r.converted, r.delivered, avg.conversion)
  const optOut = smoothed(r.optOuts, r.delivered, avg.optOut)
  const quick = r.buttons.includes('QUICK_REPLY')
  const click = quick ? smoothed(r.clicked, r.delivered, avg.click) : 0
  const points =
    10 * cap(delivery) +
    15 * cap(read) +
    (quick ? 35 : 50) * cap(reply / FULL_REPLY) +
    (quick ? 15 * cap(click / FULL_CLICK) : 0) +
    25 * cap(conversion / FULL_CONVERSION) -
    Math.min(25, optOut * 500)
  return Math.round(Math.max(0, Math.min(100, points)))
}

export function scoreTemplates(rows: readonly TemplateStatRow[]): ScoredTemplate[] {
  const avg = averages(rows)
  const scored = rows.map((r): ScoredTemplate => {
    const quick = r.buttons.includes('QUICK_REPLY')
    const score = scoreOf(r, avg)
    return {
      ...r,
      key: templateKey(r),
      rates: {
        delivery: ratio(r.delivered, r.sent),
        read: ratio(r.read, r.delivered),
        reply: ratio(r.replied, r.delivered),
        click: quick ? ratio(r.clicked, r.delivered) : null,
        conversion: ratio(r.converted, r.delivered),
        optOut: ratio(r.optOuts, r.delivered),
      },
      score,
      grade: score === null ? null : gradeOf(score),
      rank: null,
      kind: templateKind(r.headerType),
      length: lengthBucket(r.bodyLength),
      hasQuickReplies: quick,
      costPerReply: r.costInr !== null && r.replied > 0 ? r.costInr / r.replied : null,
      costPerMessage: r.costInr !== null && r.charged ? r.costInr / r.charged : null,
    }
  })
  const ranked = scored
    .filter((s) => s.score !== null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.delivered - a.delivered)
  let lastScore: number | null = null
  let lastRank = 0
  ranked.forEach((s, i) => {
    if (s.score !== lastScore) {
      lastRank = i + 1
      lastScore = s.score
    }
    s.rank = lastRank
  })
  return scored.sort(
    (a, b) =>
      (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || b.delivered - a.delivered,
  )
}

export type GroupBy = 'category' | 'kind' | 'language' | 'length' | 'buttons'

export interface GroupStat {
  key: string
  templates: number
  sent: number
  delivered: number
  readRate: number
  replyRate: number
  conversionRate: number
  optOutRate: number
  costPerReply: number | null
}

function groupKey(t: ScoredTemplate, by: GroupBy): string {
  switch (by) {
    case 'category':
      return (t.category ?? 'unknown').toLowerCase()
    case 'kind':
      return t.kind
    case 'language':
      return t.language ?? 'unknown'
    case 'length':
      return t.length
    case 'buttons':
      return t.hasQuickReplies ? 'quickReplies' : t.buttons.length > 0 ? 'linkButtons' : 'noButtons'
  }
}

export function compareGroups(templates: readonly ScoredTemplate[], by: GroupBy): GroupStat[] {
  const groups = new Map<string, ScoredTemplate[]>()
  for (const t of templates) {
    const k = groupKey(t, by)
    groups.set(k, [...(groups.get(k) ?? []), t])
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const sum = (f: (t: ScoredTemplate) => number) => list.reduce((a, t) => a + f(t), 0)
      const delivered = sum((t) => t.delivered)
      const replied = sum((t) => t.replied)
      const costed = list.filter((t) => t.costInr !== null)
      const cost = costed.reduce((a, t) => a + (t.costInr ?? 0), 0)
      const costedReplies = costed.reduce((a, t) => a + t.replied, 0)
      return {
        key,
        templates: list.length,
        sent: sum((t) => t.sent),
        delivered,
        readRate: ratio(sum((t) => t.read), delivered),
        replyRate: ratio(replied, delivered),
        conversionRate: ratio(sum((t) => t.converted), delivered),
        optOutRate: ratio(sum((t) => t.optOuts), delivered),
        costPerReply: costed.length > 0 && costedReplies > 0 ? cost / costedReplies : null,
      }
    })
    .sort((a, b) => b.delivered - a.delivered)
}

export type HintKind = 'better' | 'worse' | 'average'

export interface TemplateHint {
  kind: HintKind
  /** How many times the workspace's average reply rate, e.g. 2.1. */
  times: number
  score: number | null
  grade: Grade | null
}

/**
 * A short hint for picking a template, e.g. "gets 2.1x more replies
 * than your average". Null when there is not enough data.
 */
export function templateHint(
  templates: readonly ScoredTemplate[],
  t: Pick<TemplateStatRow, 'name' | 'language'>,
): TemplateHint | null {
  const match =
    templates.find((x) => x.name === t.name && x.language === (t.language ?? null)) ??
    (templates.filter((x) => x.name === t.name).length === 1 ? templates.find((x) => x.name === t.name) : undefined)
  if (!match || match.delivered < MIN_DELIVERED) return null
  const avg = averages(templates).reply
  if (avg <= 0) return null
  const times = Math.round((match.rates.reply / avg) * 10) / 10
  const kind: HintKind = times >= 1.2 ? 'better' : times <= 0.8 ? 'worse' : 'average'
  return { kind, times, score: match.score, grade: match.grade }
}

export function parsePerformance(raw: unknown): TemplatePerformanceData | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.templates)) return null
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
  return {
    from: String(o.from ?? ''),
    to: String(o.to ?? ''),
    timeZone: String(o.timeZone ?? 'UTC'),
    showCost: o.showCost === true,
    templates: (o.templates as Record<string, unknown>[]).map((t) => ({
      name: String(t.name ?? ''),
      language: str(t.language),
      templateId: str(t.templateId),
      category: str(t.category),
      headerType: str(t.headerType),
      buttons: Array.isArray(t.buttons) ? t.buttons.filter((b): b is string => typeof b === 'string') : [],
      bodyLength: num(t.bodyLength),
      quality: str(t.quality),
      status: str(t.status),
      sent: num(t.sent),
      failed: num(t.failed),
      delivered: num(t.delivered),
      read: num(t.read),
      replied: num(t.replied),
      clicked: num(t.clicked),
      optOuts: num(t.optOuts),
      converted: num(t.converted),
      charged: t.charged === null || t.charged === undefined ? null : num(t.charged),
      costInr: t.costInr === null || t.costInr === undefined ? null : num(t.costInr),
    })),
  }
}
