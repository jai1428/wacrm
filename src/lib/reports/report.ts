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
