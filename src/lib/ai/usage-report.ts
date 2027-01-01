// AI usage report (roadmap #80): add up the grouped rows from the
// ai_usage_summary database function into the totals and breakdowns the
// Usage & limits screen shows. Pure, so it's tested on its own.

export interface SummaryRow {
  day: string
  mode: string
  user_id: string | null
  channel: string | null
  provider: string | null
  model: string | null
  status: string
  calls: number | string
  prompt_tokens: number | string
  completion_tokens: number | string
  total_tokens: number | string
  wallet_tokens: number | string
}

export interface Bucket {
  calls: number
  tokens: number
  walletTokens: number
  failed: number
  blocked: number
}

export interface UsageReport {
  totals: Bucket & { promptTokens: number; completionTokens: number }
  byFeature: (Bucket & { feature: string })[]
  /** user_id null = automatic (auto-reply, insights, follow-ups…). */
  byPerson: (Bucket & { userId: string | null })[]
  byChannel: (Bucket & { channel: string })[]
  byModel: (Bucket & { provider: string; model: string })[]
  daily: { date: string; tokens: number; calls: number }[]
}

const empty = (): Bucket => ({ calls: 0, tokens: 0, walletTokens: 0, failed: 0, blocked: 0 })

function add(b: Bucket, r: SummaryRow) {
  const calls = Number(r.calls) || 0
  b.calls += calls
  b.tokens += Number(r.total_tokens) || 0
  b.walletTokens += Number(r.wallet_tokens) || 0
  if (r.status === 'failed') b.failed += calls
  if (r.status === 'blocked') b.blocked += calls
}

const byTokens = <T extends Bucket>(a: T, b: T) => b.tokens - a.tokens || b.calls - a.calls

/** `dayKeys` are the report's days, oldest first; days with no use show as zero. */
export function buildUsageReport(rows: SummaryRow[], dayKeys: string[]): UsageReport {
  const totals = { ...empty(), promptTokens: 0, completionTokens: 0 }
  const feature = new Map<string, Bucket>()
  const person = new Map<string, Bucket>()
  const channel = new Map<string, Bucket>()
  const model = new Map<string, Bucket & { provider: string; model: string }>()
  const daily = new Map(dayKeys.map((d) => [d, { date: d, tokens: 0, calls: 0 }]))

  for (const r of rows) {
    add(totals, r)
    totals.promptTokens += Number(r.prompt_tokens) || 0
    totals.completionTokens += Number(r.completion_tokens) || 0

    const f = feature.get(r.mode) ?? empty()
    add(f, r)
    feature.set(r.mode, f)

    const pk = r.user_id ?? ''
    const p = person.get(pk) ?? empty()
    add(p, r)
    person.set(pk, p)

    const ck = r.channel ?? 'none'
    const c = channel.get(ck) ?? empty()
    add(c, r)
    channel.set(ck, c)

    if (r.model) {
      const mk = `${r.provider ?? ''}:${r.model}`
      const m = model.get(mk) ?? { ...empty(), provider: r.provider ?? '', model: r.model }
      add(m, r)
      model.set(mk, m)
    }

    const d = daily.get(r.day)
    if (d && r.status === 'ok') {
      d.tokens += Number(r.total_tokens) || 0
      d.calls += Number(r.calls) || 0
    }
  }

  return {
    totals,
    byFeature: [...feature].map(([k, b]) => ({ feature: k, ...b })).sort(byTokens),
    byPerson: [...person].map(([k, b]) => ({ userId: k || null, ...b })).sort(byTokens),
    byChannel: [...channel].map(([k, b]) => ({ channel: k, ...b })).sort(byTokens),
    byModel: [...model.values()].sort(byTokens),
    daily: [...daily.values()],
  }
}

/** One CSV field, quoted when needed (and guarded against spreadsheet formulas). */
export function csvField(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
