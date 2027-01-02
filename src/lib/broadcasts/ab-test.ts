/**
 * Broadcast A/B tests (roadmap #77): splitting the audience, reading
 * the results and saying how sure the winner is.
 */

export type AbMetric = 'replies' | 'reads' | 'clicks' | 'conversions'
export const AB_METRICS: AbMetric[] = ['replies', 'reads', 'clicks', 'conversions']
export const AB_LABELS = ['A', 'B', 'C', 'D'] as const
export type AbLabel = (typeof AB_LABELS)[number]
export const AB_SHARES = [10, 20, 30, 50] as const
export const AB_WAITS = [60, 120, 240, 720, 1440] as const
export const MAX_VARIANTS = 4
/** Below this many people per version, results are mostly luck. */
export const MIN_PER_VERSION = 50

export type ExperimentStatus = 'draft' | 'testing' | 'awaiting_approval' | 'sending_winner' | 'done' | 'cancelled'

export interface VariantResult {
  label: AbLabel
  broadcastId: string
  template: string
  broadcastStatus: string
  recipients: number
  pending: number
  sent: number
  failed: number
  delivered: number
  read: number
  replied: number
  clicked: number
  converted: number
}

export interface ExperimentResults {
  variants: VariantResult[]
  holdouts: number
}

/** Shuffles a copy (Fisher–Yates) with the given random source. */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Splits the audience: `share`% go to the test, dealt evenly to the
 * versions; the rest wait for the winner. Every version gets at least
 * one person when the audience allows it.
 */
export function splitAudience<T>(
  items: readonly T[],
  share: number,
  versions: number,
  random: () => number = Math.random,
): { groups: T[][]; rest: T[] } {
  const mixed = shuffle(items, random)
  const wanted = Math.round((mixed.length * Math.min(Math.max(share, 0), 100)) / 100)
  const testCount = Math.min(mixed.length, Math.max(wanted, versions))
  const groups: T[][] = Array.from({ length: versions }, () => [])
  mixed.slice(0, testCount).forEach((item, i) => groups[i % versions].push(item))
  return { groups, rest: mixed.slice(testCount) }
}

/** People per version for an audience of `size`. */
export function perVersion(size: number, share: number, versions: number): number {
  if (versions <= 0) return 0
  return Math.floor(Math.max(Math.round((size * share) / 100), versions) / versions)
}

export function metricCount(v: VariantResult, metric: AbMetric): number {
  switch (metric) {
    case 'reads':
      return v.read
    case 'clicks':
      return v.clicked
    case 'conversions':
      return v.converted
    default:
      return v.replied
  }
}

export function rateOf(v: VariantResult, metric: AbMetric): number {
  return v.delivered > 0 ? metricCount(v, metric) / v.delivered : 0
}

function normalCdf(z: number): number {
  // Abramowitz and Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2)
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) *
      Math.exp(-(z * z) / 2)
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

/**
 * How sure we can be that the better of two versions really is better
 * (one-sided two-proportion z-test), 0–100. 50 means a coin toss.
 */
export function confidence(hitsA: number, nA: number, hitsB: number, nB: number): number {
  if (nA <= 0 || nB <= 0) return 0
  const pA = hitsA / nA
  const pB = hitsB / nB
  const pooled = (hitsA + hitsB) / (nA + nB)
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB))
  if (se === 0) return pA === pB ? 50 : 100
  return Math.round(normalCdf(Math.abs(pA - pB) / se) * 100)
}

export interface Leader {
  label: AbLabel
  rate: number
  /** Versus the runner-up, 0–100; null with one version or no data. */
  confidence: number | null
  /** How much better than the runner-up, e.g. 0.35 = 35% more. */
  lift: number | null
  tie: boolean
}

export function leaderOf(variants: readonly VariantResult[], metric: AbMetric): Leader | null {
  const withData = variants.filter((v) => v.delivered > 0)
  if (withData.length === 0) return null
  const sorted = [...withData].sort((a, b) => rateOf(b, metric) - rateOf(a, metric) || a.label.localeCompare(b.label))
  const best = sorted[0]
  const second = sorted[1]
  const rate = rateOf(best, metric)
  if (!second) return { label: best.label, rate, confidence: null, lift: null, tie: false }
  const secondRate = rateOf(second, metric)
  return {
    label: best.label,
    rate,
    confidence: confidence(metricCount(best, metric), best.delivered, metricCount(second, metric), second.delivered),
    lift: secondRate > 0 ? rate / secondRate - 1 : null,
    tie: rate === secondRate,
  }
}

export function parseResults(raw: unknown): ExperimentResults | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.variants)) return null
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0)
  return {
    holdouts: n(o.holdouts),
    variants: (o.variants as Record<string, unknown>[])
      .filter((v) => (AB_LABELS as readonly string[]).includes(String(v.label)))
      .map((v) => ({
        label: String(v.label) as AbLabel,
        broadcastId: String(v.broadcastId ?? ''),
        template: String(v.template ?? ''),
        broadcastStatus: String(v.broadcastStatus ?? ''),
        recipients: n(v.recipients),
        pending: n(v.pending),
        sent: n(v.sent),
        failed: n(v.failed),
        delivered: n(v.delivered),
        read: n(v.read),
        replied: n(v.replied),
        clicked: n(v.clicked),
        converted: n(v.converted),
      })),
  }
}
