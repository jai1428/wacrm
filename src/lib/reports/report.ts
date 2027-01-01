import { csvField } from '@/lib/ai/usage-report'

/**
 * Shapes of report_business() and report_team() (migration 120) and the
 * small sums the Reports page shows on top of them. Pure: no I/O.
 */

export interface BusinessTotals {
  leads: number
  replied: number
  inPipeline: number
  wonLeads: number
  adLeads: number
  dealsWon: number
  revenue: number
  adSpend: number
  messageFees: number
  aiCredits: number
  aiSpend: number
}

export interface SourceRow {
  source: string
  leads: number
  replied: number
  wonLeads: number
  dealsWon: number
  revenue: number
}

export interface CampaignRow {
  key: string
  name: string
  leads: number
  wonLeads: number
  dealsWon: number
  revenue: number
  spend: number
  clicks: number
  metaLeads: number
}

export interface StageRow {
  pipeline: string
  stage: string
  deals: number
  value: number
}

export interface BusinessReport {
  from: string
  to: string
  currency: string
  adCurrency: string | null
  walletCurrency: string
  current: BusinessTotals
  previous: BusinessTotals
  openPipeline: { deals: number; value: number }
  otherCurrencyDeals: number
  bySource: SourceRow[]
  byCampaign: CampaignRow[]
  pipeline: StageRow[]
}

export interface MemberRow {
  userId: string
  name: string | null
  avatarUrl: string | null
  role: string | null
  openChats: number
  newChats: number
  replies: number
  answered: number
  medianMinutes: number | null
  overTarget: number
  untouched: number
  followUpsDue: number
  followUpsOverdue: number
  followUpsSet: number
  outcomes: number
  converted: number
  dealsWon: number
  wonValue: number
  dealsLost: number
  openValue: number
  calls: number
  callMinutes: number
}

export interface TeamRow {
  id: string
  name: string
  memberIds: string[]
  medianMinutes: number | null
}

export interface TeamReport {
  from: string
  to: string
  currency: string
  replyTargetMinutes: number
  manager: boolean
  members: MemberRow[]
  teams: TeamRow[]
  unassigned: { openChats: number; untouched: number; followUpsOverdue: number } | null
  ai: { replies: number } | null
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}
const numOrNull = (v: unknown): number | null => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)

const TOTAL_KEYS: (keyof BusinessTotals)[] = [
  'leads', 'replied', 'inPipeline', 'wonLeads', 'adLeads', 'dealsWon', 'revenue', 'adSpend', 'messageFees', 'aiCredits', 'aiSpend',
]

function totals(raw: unknown): BusinessTotals {
  const r = (raw ?? {}) as Record<string, unknown>
  return Object.fromEntries(TOTAL_KEYS.map((k) => [k, num(r[k])])) as unknown as BusinessTotals
}

const rows = (raw: unknown): Record<string, unknown>[] => (Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [])

/** Reads report_business() output; Postgres numerics can arrive as strings. */
export function parseBusinessReport(raw: unknown): BusinessReport {
  const r = (raw ?? {}) as Record<string, unknown>
  const open = (r.openPipeline ?? {}) as Record<string, unknown>
  return {
    from: String(r.from ?? ''),
    to: String(r.to ?? ''),
    currency: String(r.currency ?? 'INR'),
    adCurrency: r.adCurrency ? String(r.adCurrency) : null,
    walletCurrency: String(r.walletCurrency ?? 'INR'),
    current: totals(r.current),
    previous: totals(r.previous),
    openPipeline: { deals: num(open.deals), value: num(open.value) },
    otherCurrencyDeals: num(r.otherCurrencyDeals),
    bySource: rows(r.bySource).map((s) => ({
      source: String(s.source ?? 'unknown'),
      leads: num(s.leads),
      replied: num(s.replied),
      wonLeads: num(s.wonLeads),
      dealsWon: num(s.dealsWon),
      revenue: num(s.revenue),
    })),
    byCampaign: rows(r.byCampaign).map((c) => ({
      key: String(c.key ?? ''),
      name: String(c.name ?? ''),
      leads: num(c.leads),
      wonLeads: num(c.wonLeads),
      dealsWon: num(c.dealsWon),
      revenue: num(c.revenue),
      spend: num(c.spend),
      clicks: num(c.clicks),
      metaLeads: num(c.metaLeads),
    })),
    pipeline: rows(r.pipeline).map((s) => ({
      pipeline: String(s.pipeline ?? ''),
      stage: String(s.stage ?? ''),
      deals: num(s.deals),
      value: num(s.value),
    })),
  }
}

/** Reads report_team() output. */
export function parseTeamReport(raw: unknown): TeamReport {
  const r = (raw ?? {}) as Record<string, unknown>
  const un = r.unassigned as Record<string, unknown> | null | undefined
  const ai = r.ai as Record<string, unknown> | null | undefined
  return {
    from: String(r.from ?? ''),
    to: String(r.to ?? ''),
    currency: String(r.currency ?? 'INR'),
    replyTargetMinutes: num(r.replyTargetMinutes) || 5,
    manager: r.manager === true,
    members: rows(r.members).map((m) => ({
      userId: String(m.userId ?? ''),
      name: m.name ? String(m.name) : null,
      avatarUrl: m.avatarUrl ? String(m.avatarUrl) : null,
      role: m.role ? String(m.role) : null,
      openChats: num(m.openChats),
      newChats: num(m.newChats),
      replies: num(m.replies),
      answered: num(m.answered),
      medianMinutes: numOrNull(m.medianMinutes),
      overTarget: num(m.overTarget),
      untouched: num(m.untouched),
      followUpsDue: num(m.followUpsDue),
      followUpsOverdue: num(m.followUpsOverdue),
      followUpsSet: num(m.followUpsSet),
      outcomes: num(m.outcomes),
      converted: num(m.converted),
      dealsWon: num(m.dealsWon),
      wonValue: num(m.wonValue),
      dealsLost: num(m.dealsLost),
      openValue: num(m.openValue),
      calls: num(m.calls),
      callMinutes: num(m.callMinutes),
    })),
    teams: rows(r.teams).map((t) => ({
      id: String(t.id ?? ''),
      name: String(t.name ?? ''),
      memberIds: Array.isArray(t.memberIds) ? (t.memberIds as unknown[]).map(String) : [],
      medianMinutes: numOrNull(t.medianMinutes),
    })),
    unassigned: un
      ? { openChats: num(un.openChats), untouched: num(un.untouched), followUpsOverdue: num(un.followUpsOverdue) }
      : null,
    ai: ai ? { replies: num(ai.replies) } : null,
  }
}

/** part ÷ whole as a whole percent, or null when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  if (!whole) return null
  return Math.round((part / whole) * 100)
}

/** Cost per item (per lead, per sale), or null with no items. */
export function costPer(spend: number, count: number): number | null {
  if (!count || !spend) return null
  return spend / count
}

/** What came back for each unit spent (3 = three times the spend). */
export function returnMultiple(revenue: number, spend: number): number | null {
  if (!spend) return null
  return Math.round((revenue / spend) * 10) / 10
}

/** Ads, WhatsApp message fees and AI together. */
export function totalSpend(t: Pick<BusinessTotals, 'adSpend' | 'messageFees' | 'aiSpend'>): number {
  return Math.round((t.adSpend + t.messageFees + t.aiSpend) * 100) / 100
}

/**
 * Ad spend, fees and AI can only be added to revenue when they are in
 * the same currency (the wallet is in rupees, ads in the ad account's).
 */
export function sameMoney(report: Pick<BusinessReport, 'currency' | 'adCurrency' | 'walletCurrency'>): boolean {
  return report.currency === report.walletCurrency && (!report.adCurrency || report.adCurrency === report.currency)
}

export type FunnelStep = 'leads' | 'replied' | 'inPipeline' | 'wonLeads'
export const FUNNEL_STEPS: FunnelStep[] = ['leads', 'replied', 'inPipeline', 'wonLeads']

/** Each funnel step with its share of leads and of the step before. */
export function funnel(t: BusinessTotals): { step: FunnelStep; count: number; ofLeads: number | null; ofPrevious: number | null }[] {
  return FUNNEL_STEPS.map((step, i) => ({
    step,
    count: t[step],
    ofLeads: i === 0 ? null : percent(t[step], t.leads),
    ofPrevious: i === 0 ? null : percent(t[step], t[FUNNEL_STEPS[i - 1]]),
  }))
}

export interface TeamTotals {
  id: string
  name: string
  members: number
  newChats: number
  replies: number
  untouched: number
  followUpsOverdue: number
  dealsWon: number
  wonValue: number
  calls: number
  medianMinutes: number | null
}

/** Each team's totals from its members' rows. */
export function teamTotals(report: Pick<TeamReport, 'teams' | 'members'>): TeamTotals[] {
  const byId = new Map(report.members.map((m) => [m.userId, m]))
  return report.teams.map((t) => {
    const ms = t.memberIds.map((id) => byId.get(id)).filter((m): m is MemberRow => !!m)
    const sum = (k: keyof MemberRow) => ms.reduce((a, m) => a + (Number(m[k]) || 0), 0)
    return {
      id: t.id,
      name: t.name,
      members: ms.length,
      newChats: sum('newChats'),
      replies: sum('replies'),
      untouched: sum('untouched'),
      followUpsOverdue: sum('followUpsOverdue'),
      dealsWon: sum('dealsWon'),
      wonValue: sum('wonValue'),
      calls: sum('calls'),
      medianMinutes: t.medianMinutes,
    }
  })
}

export type MemberSort = 'wonValue' | 'dealsWon' | 'newChats' | 'replies' | 'medianMinutes' | 'followUpsOverdue' | 'untouched' | 'conversion' | 'calls'

/** Deals won per new chat, in percent. */
export function memberConversion(m: Pick<MemberRow, 'dealsWon' | 'newChats'>): number | null {
  return percent(m.dealsWon, m.newChats)
}

/** Sorts the leaderboard; reply time sorts fastest first, empty last. */
export function sortMembers(members: MemberRow[], by: MemberSort): MemberRow[] {
  const value = (m: MemberRow): number | null =>
    by === 'conversion' ? memberConversion(m) : by === 'medianMinutes' ? m.medianMinutes : m[by]
  const asc = by === 'medianMinutes'
  return [...members].sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    if (va == null && vb == null) return (a.name ?? '').localeCompare(b.name ?? '')
    if (va == null) return 1
    if (vb == null) return -1
    if (va !== vb) return asc ? va - vb : vb - va
    return (a.name ?? '').localeCompare(b.name ?? '')
  })
}

/** A CSV file from a header row and data rows (numbers stay numbers). */
export function toCsv(headers: string[], data: unknown[][]): string {
  return [headers, ...data].map((row) => row.map(csvField).join(',')).join('\r\n')
}

// ------------------------------------------------------------
// Trend (report_trend)
// ------------------------------------------------------------

export const TREND_METRICS = ['leads', 'replied', 'dealsWon', 'revenue', 'adSpend', 'replies', 'incoming'] as const
export type TrendMetric = (typeof TREND_METRICS)[number]

export interface TrendPoint extends Record<TrendMetric, number> {
  t: string
  aiReplies: number
}

export interface TrendReport {
  unit: 'day' | 'week'
  currency: string
  points: TrendPoint[]
}

export function parseTrend(raw: unknown): TrendReport {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    unit: r.unit === 'week' ? 'week' : 'day',
    currency: String(r.currency ?? 'INR'),
    points: rows(r.points).map((p) => ({
      t: String(p.t ?? ''),
      leads: num(p.leads),
      replied: num(p.replied),
      dealsWon: num(p.dealsWon),
      revenue: num(p.revenue),
      adSpend: num(p.adSpend),
      replies: num(p.replies),
      incoming: num(p.incoming),
      aiReplies: num(p.aiReplies),
    })),
  }
}

/** The busiest point of a metric, for a one-line summary under the chart. */
export function peak(points: TrendPoint[], metric: TrendMetric): TrendPoint | null {
  let best: TrendPoint | null = null
  for (const p of points) if (p[metric] > 0 && (!best || p[metric] > best[metric])) best = p
  return best
}

// ------------------------------------------------------------
// Drill-down (report_drill)
// ------------------------------------------------------------

export const DRILL_KINDS = ['leads', 'replied', 'not_replied', 'in_pipeline', 'won_leads', 'source', 'campaign', 'untouched', 'overdue', 'deals_won'] as const
export type DrillKind = (typeof DRILL_KINDS)[number]

export interface DrillRequest {
  kind: DrillKind
  /** Lead source, campaign key, or 'unassigned'. */
  key?: string | null
  /** A teammate's user id. */
  user?: string | null
  title: string
}

export interface DrillRow {
  contactId: string | null
  name: string | null
  phone: string | null
  source: string | null
  conversationId: string | null
  agent: string | null
  createdAt?: string | null
  firstTouchedAt?: string | null
  nextFollowUpAt?: string | null
  disposition?: string | null
  dealId?: string
  title?: string | null
  value?: number
  currency?: string | null
  closedAt?: string | null
}

export interface DrillResult {
  kind: 'contacts' | 'deals'
  total: number
  rows: DrillRow[]
}

const str = (v: unknown): string | null => (v == null || v === '' ? null : String(v))

export function parseDrill(raw: unknown): DrillResult {
  const r = (raw ?? {}) as Record<string, unknown>
  return {
    kind: r.kind === 'deals' ? 'deals' : 'contacts',
    total: num(r.total),
    rows: rows(r.rows).map((x) => ({
      contactId: str(x.contactId),
      name: str(x.name),
      phone: str(x.phone),
      source: str(x.source),
      conversationId: str(x.conversationId),
      agent: str(x.agent),
      createdAt: str(x.createdAt),
      firstTouchedAt: str(x.firstTouchedAt),
      nextFollowUpAt: str(x.nextFollowUpAt),
      disposition: str(x.disposition),
      dealId: x.dealId ? String(x.dealId) : undefined,
      title: str(x.title),
      value: x.value == null ? undefined : num(x.value),
      currency: str(x.currency),
      closedAt: str(x.closedAt),
    })),
  }
}

// ------------------------------------------------------------
// Monthly targets (report_targets)
// ------------------------------------------------------------

export type TargetMetric = 'leads' | 'deals_won' | 'revenue'

export interface Target {
  userId: string | null
  metric: TargetMetric
  monthly: number
}

export function parseTargets(raw: unknown): Target[] {
  return rows(raw)
    .map((t) => ({
      userId: t.user_id ? String(t.user_id) : null,
      metric: String(t.metric) as TargetMetric,
      monthly: num(t.monthly),
    }))
    .filter((t) => (t.metric === 'leads' || t.metric === 'deals_won' || t.metric === 'revenue') && t.monthly > 0)
}

export function findTarget(targets: Target[], metric: TargetMetric, userId: string | null = null): number | null {
  return targets.find((t) => t.metric === metric && t.userId === userId)?.monthly ?? null
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()
}

/**
 * A monthly target scaled to a period: each calendar month it touches
 * counts for the share of its days inside the period. So a full month is
 * the monthly target, the first 15 days of a 30-day month are half of it,
 * and a period across two months takes a part of each.
 */
export function targetForPeriod(monthly: number, from: string, to: string): number {
  let total = 0
  let cur = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (cur <= end) {
    const y = cur.getUTCFullYear()
    const m = cur.getUTCMonth()
    const dim = daysInMonth(y, m)
    const monthEnd = new Date(Date.UTC(y, m, dim))
    const last = monthEnd < end ? monthEnd : end
    const days = Math.round((last.getTime() - cur.getTime()) / 86_400_000) + 1
    total += (monthly * days) / dim
    cur = new Date(Date.UTC(y, m + 1, 1))
  }
  return Math.round(total * 100) / 100
}

/** Progress against a target in percent (can pass 100), or null without a target. */
export function progress(actual: number, target: number | null): number | null {
  if (!target) return null
  return Math.round((actual / target) * 100)
}

// ------------------------------------------------------------
// Workspace health and wallets (report_health)
// ------------------------------------------------------------

export interface HealthReport {
  creditPriceInr: number | null
  wallets: {
    message: { balance: number; usedPeriod: number; used30d: number; lastTopupAt: string | null }
    ai: {
      topupCredits: number
      planCredits: number
      planAllowance: number
      usedPeriod: number
      used30d: number
      lastTopupAt: string | null
    }
  }
  number: { status: string | null; connectedAt: string | null; registrationError: string | null; quality: string | null; qualityAt: string | null } | null
  broadcasts: { count: number; recipients: number; sent: number; delivered: number; read: number; replied: number; failed: number; paused: number; topErrors: { error: string; count: number }[] }
  messages: { outgoing: number; failed: number; topErrors: { code: number | null; title: string; count: number }[] }
  automations: { runs: number; failed: number; partial: number; top: { id: string; name: string; failed: number; lastError: string | null; lastAt: string | null }[] }
  flows: { runs: number; completed: number; handedOff: number; timedOut: number; failed: number }
  incomingHooks: { received: number; errors: number; partial: number; off: number }
  outgoingWebhooks: { host: string | null; active: boolean; failures: number; lastDeliveryAt: string | null }[]
  leadForms: { received: number; errors: number; noPhone: number; partial: number; off: number }
  ai: { calls: number; failed: number; blocked: number }
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const nums = <K extends string>(v: unknown, keys: K[]): Record<K, number> => {
  const o = obj(v)
  return Object.fromEntries(keys.map((k) => [k, num(o[k])])) as Record<K, number>
}

export function parseHealth(raw: unknown): HealthReport {
  const r = obj(raw)
  const w = obj(r.wallets)
  const m = obj(w.message)
  const a = obj(w.ai)
  const n = r.number ? obj(r.number) : null
  const b = obj(r.broadcasts)
  const msg = obj(r.messages)
  const au = obj(r.automations)
  return {
    creditPriceInr: numOrNull(r.creditPriceInr),
    wallets: {
      message: { balance: num(m.balance), usedPeriod: num(m.usedPeriod), used30d: num(m.used30d), lastTopupAt: str(m.lastTopupAt) },
      ai: {
        topupCredits: num(a.topupCredits),
        planCredits: num(a.planCredits),
        planAllowance: num(a.planAllowance),
        usedPeriod: num(a.usedPeriod),
        used30d: num(a.used30d),
        lastTopupAt: str(a.lastTopupAt),
      },
    },
    number: n
      ? { status: str(n.status), connectedAt: str(n.connectedAt), registrationError: str(n.registrationError), quality: str(n.quality), qualityAt: str(n.qualityAt) }
      : null,
    broadcasts: {
      ...nums(b, ['count', 'recipients', 'sent', 'delivered', 'read', 'replied', 'failed', 'paused']),
      topErrors: rows(b.topErrors).map((e) => ({ error: String(e.error ?? ''), count: num(e.count) })),
    },
    messages: {
      ...nums(msg, ['outgoing', 'failed']),
      topErrors: rows(msg.topErrors).map((e) => ({ code: numOrNull(e.code), title: String(e.title ?? ''), count: num(e.count) })),
    },
    automations: {
      ...nums(au, ['runs', 'failed', 'partial']),
      top: rows(au.top).map((x) => ({
        id: String(x.id ?? ''),
        name: String(x.name ?? ''),
        failed: num(x.failed),
        lastError: str(x.lastError),
        lastAt: str(x.lastAt),
      })),
    },
    flows: nums(r.flows, ['runs', 'completed', 'handedOff', 'timedOut', 'failed']),
    incomingHooks: nums(r.incomingHooks, ['received', 'errors', 'partial', 'off']),
    outgoingWebhooks: rows(r.outgoingWebhooks).map((x) => ({
      host: str(x.host),
      active: x.active === true,
      failures: num(x.failures),
      lastDeliveryAt: str(x.lastDeliveryAt),
    })),
    leadForms: nums(r.leadForms, ['received', 'errors', 'noPhone', 'partial', 'off']),
    ai: nums(r.ai, ['calls', 'failed', 'blocked']),
  }
}

/** About how many days a balance lasts at the last 30 days' pace; null with no recent use. */
export function daysLeft(balance: number, used30d: number): number | null {
  if (used30d <= 0) return null
  return Math.max(0, Math.floor(balance / (used30d / 30)))
}

/** A balance is running low when it lasts under a week, or is empty. */
export function lowBalance(balance: number, used30d: number): boolean {
  if (balance <= 0) return true
  const d = daysLeft(balance, used30d)
  return d != null && d < 7
}

// ------------------------------------------------------------
// Compare two periods
// ------------------------------------------------------------

/** Change from b to a in whole percent; null when b is zero or either is missing. */
export function changePct(a: number | null, b: number | null): number | null {
  if (a == null || b == null || b === 0) return null
  return Math.round(((a - b) / b) * 100)
}

/** Rows keyed by `key` from two lists, in the order of the bigger side. */
export function pairRows<T>(a: T[], b: T[], key: (x: T) => string, size: (x: T) => number): { key: string; a: T | null; b: T | null }[] {
  const map = new Map<string, { key: string; a: T | null; b: T | null }>()
  for (const x of a) map.set(key(x), { key: key(x), a: x, b: null })
  for (const x of b) {
    const cur = map.get(key(x))
    if (cur) cur.b = x
    else map.set(key(x), { key: key(x), a: null, b: x })
  }
  return [...map.values()].sort(
    (p, q) => Math.max(q.a ? size(q.a) : 0, q.b ? size(q.b) : 0) - Math.max(p.a ? size(p.a) : 0, p.b ? size(p.b) : 0),
  )
}

// ------------------------------------------------------------
// Stage timing (report_stages) and cohorts (report_cohorts)
// ------------------------------------------------------------

export interface StageTiming {
  id: string
  name: string
  entered: number
  openNow: number
  openValue: number
  medianDays: number | null
  waitingDays: number | null
  movedOn: number
  movedBack: number
  won: number
  lost: number
}

export interface PipelineTiming {
  id: string
  name: string
  newDeals: number
  won: number
  lost: number
  daysToWin: number | null
  stages: StageTiming[]
}

export interface StagesReport {
  currency: string
  trackedMoves: number
  backfilledDeals: number
  pipelines: PipelineTiming[]
}

export function parseStages(raw: unknown): StagesReport {
  const r = obj(raw)
  return {
    currency: String(r.currency ?? 'INR'),
    trackedMoves: num(r.trackedMoves),
    backfilledDeals: num(r.backfilledDeals),
    pipelines: rows(r.pipelines).map((p) => ({
      id: String(p.id ?? ''),
      name: String(p.name ?? ''),
      newDeals: num(p.newDeals),
      won: num(p.won),
      lost: num(p.lost),
      daysToWin: numOrNull(p.daysToWin),
      stages: rows(p.stages).map((s) => ({
        id: String(s.id ?? ''),
        name: String(s.name ?? ''),
        entered: num(s.entered),
        openNow: num(s.openNow),
        openValue: num(s.openValue),
        medianDays: numOrNull(s.medianDays),
        waitingDays: numOrNull(s.waitingDays),
        movedOn: num(s.movedOn),
        movedBack: num(s.movedBack),
        won: num(s.won),
        lost: num(s.lost),
      })),
    })),
  }
}

/** The stage where the most deals that left it were lost: the biggest leak. */
export function leakiestStage(p: PipelineTiming): StageTiming | null {
  let best: StageTiming | null = null
  for (const s of p.stages) if (s.lost > 0 && (!best || s.lost > best.lost)) best = s
  return best
}

/** The stage deals wait in longest (by middle days). */
export function slowestStage(p: PipelineTiming): StageTiming | null {
  let best: StageTiming | null = null
  for (const s of p.stages) if (s.medianDays != null && (!best || s.medianDays > (best.medianDays ?? 0))) best = s
  return best
}

export interface CohortMonth {
  month: string
  ageDays: number
  leads: number
  replied: number
  repliedSameDay: number
  inPipeline: number
  won: number
  won30: number
  won60: number
  won90: number
  revenue: number
  medianReplyHours: number | null
}

export function parseCohorts(raw: unknown): { currency: string; months: CohortMonth[] } {
  const r = obj(raw)
  return {
    currency: String(r.currency ?? 'INR'),
    months: rows(r.months).map((m) => ({
      month: String(m.month ?? ''),
      ageDays: num(m.ageDays),
      leads: num(m.leads),
      replied: num(m.replied),
      repliedSameDay: num(m.repliedSameDay),
      inPipeline: num(m.inPipeline),
      won: num(m.won),
      won30: num(m.won30),
      won60: num(m.won60),
      won90: num(m.won90),
      revenue: num(m.revenue),
      medianReplyHours: numOrNull(m.medianReplyHours),
    })),
  }
}

/** A "won within N days" figure only means something once the month's leads are N days old. */
export function cohortReady(m: Pick<CohortMonth, 'ageDays' | 'month'>, days: number): boolean {
  // ageDays counts from the 1st; the month's last leads need the full window too.
  const [y, mo] = m.month.split('-').map(Number)
  const length = y && mo ? new Date(Date.UTC(y, mo, 0)).getUTCDate() : 31
  return m.ageDays - (length - 1) >= days
}
