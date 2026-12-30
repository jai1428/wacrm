// Ad spend and return on ad spend (roadmap #61): pure helpers.
// Meta calls are in ./spend-api.ts, the sync in ./spend-sync.ts.

import type { AdReportRow } from './report'

/** "act_123", "123" or a pasted URL bit → "123", or null. */
export function normalizeAdAccountId(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const m = /(?:act_)?(\d{5,25})/.exec(input.trim())
  return m ? m[1] : null
}

/** One day of one ad, as stored in ad_spend_daily. */
export interface SpendRow {
  day: string
  ad_id: string
  ad_name: string | null
  adset_id: string | null
  adset_name: string | null
  campaign_id: string | null
  campaign_name: string | null
  spend: number
  impressions: number
  clicks: number
}

const cut = (v: unknown, n: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? n : 0
}

/** Rows from GET /act_{id}/insights?level=ad&time_increment=1; anything malformed is dropped. */
export function parseInsightRows(data: unknown): SpendRow[] {
  if (!Array.isArray(data)) return []
  const out: SpendRow[] = []
  for (const r of data as Record<string, unknown>[]) {
    const adId = typeof r?.ad_id === 'string' && /^\d{3,40}$/.test(r.ad_id) ? r.ad_id : null
    const day = typeof r?.date_start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date_start) ? r.date_start : null
    if (!adId || !day) continue
    out.push({
      day,
      ad_id: adId,
      ad_name: cut(r.ad_name, 400),
      adset_id: cut(r.adset_id, 40),
      adset_name: cut(r.adset_name, 400),
      campaign_id: cut(r.campaign_id, 40),
      campaign_name: cut(r.campaign_name, 400),
      spend: Math.round(num(r.spend) * 100) / 100,
      impressions: Math.round(num(r.impressions)),
      clicks: Math.round(num(r.clicks)),
    })
  }
  return out
}

/** The calendar day (YYYY-MM-DD) in a time zone, `back` days ago. */
export function dayIn(timeZone: string | null | undefined, back = 0, now = new Date()): string {
  const d = new Date(now.getTime() - back * 86_400_000)
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  }
}

/* ------------------------------------------------------------------ */
/* Return on ad spend                                                  */
/* ------------------------------------------------------------------ */

export type RoiLevel = 'ad' | 'adset' | 'campaign'

export interface RoiRow {
  key: string
  /** Ad, ad set or campaign name. */
  name: string
  /** The ad row from the WhatsApp side, for thumbnails and links (ads only). */
  ad: AdReportRow | null
  adId: string | null
  adsetName: string | null
  campaignName: string | null
  spend: number
  impressions: number
  adClicks: number
  /** Taps that opened a WhatsApp chat (from #23). */
  chats: number
  leads: number
  newContacts: number
  converted: number
  wonDeals: number
  wonValue: number
  lastChat: string | null
}

export const costPer = (spend: number, count: number): number | null => (spend > 0 && count > 0 ? spend / count : null)
export const roas = (value: number, spend: number): number | null => (spend > 0 ? value / spend : null)

interface SpendTotal {
  ad_name: string | null
  adset_id: string | null
  adset_name: string | null
  campaign_id: string | null
  campaign_name: string | null
  spend: number
  impressions: number
  clicks: number
}

function totalByAd(spend: readonly SpendRow[]): Map<string, SpendTotal> {
  const map = new Map<string, SpendTotal & { lastDay: string }>()
  for (const s of spend) {
    const t = map.get(s.ad_id)
    if (!t) {
      map.set(s.ad_id, { ...s, lastDay: s.day })
      continue
    }
    t.spend += s.spend
    t.impressions += s.impressions
    t.clicks += s.clicks
    // Names from the latest day win (ads get renamed).
    if (s.day >= t.lastDay) {
      t.lastDay = s.day
      t.ad_name = s.ad_name ?? t.ad_name
      t.adset_id = s.adset_id ?? t.adset_id
      t.adset_name = s.adset_name ?? t.adset_name
      t.campaign_id = s.campaign_id ?? t.campaign_id
      t.campaign_name = s.campaign_name ?? t.campaign_name
    }
  }
  return map
}

/**
 * One row per ad: the WhatsApp side (chats, leads, sales from ad_report)
 * joined to what Meta says the ad cost. Ads that spent money but brought
 * no chats are included; chats without an ad id keep their own row.
 */
export function buildRoiRows(ads: readonly AdReportRow[], spend: readonly SpendRow[]): RoiRow[] {
  const totals = totalByAd(spend)
  const rows: RoiRow[] = []
  const seen = new Set<string>()
  for (const a of ads) {
    const id = a.source_id && /^\d{3,40}$/.test(a.source_id) ? a.source_id : null
    const t = id ? totals.get(id) : undefined
    if (id) seen.add(id)
    rows.push({
      key: a.ad_key,
      name: t?.ad_name || a.headline?.trim() || (id ? `Ad ${id}` : 'Unnamed ad'),
      ad: a,
      adId: id,
      adsetName: t?.adset_name ?? null,
      campaignName: t?.campaign_name ?? null,
      spend: t?.spend ?? 0,
      impressions: t?.impressions ?? 0,
      adClicks: t?.clicks ?? 0,
      chats: Number(a.clicks),
      leads: Number(a.leads),
      newContacts: Number(a.new_contacts),
      converted: Number(a.converted),
      wonDeals: Number(a.won_deals),
      wonValue: Number(a.won_value),
      lastChat: a.last_click,
    })
  }
  for (const [id, t] of totals) {
    if (seen.has(id) || t.spend <= 0) continue
    rows.push({
      key: id,
      name: t.ad_name || `Ad ${id}`,
      ad: null,
      adId: id,
      adsetName: t.adset_name,
      campaignName: t.campaign_name,
      spend: t.spend,
      impressions: t.impressions,
      adClicks: t.clicks,
      chats: 0,
      leads: 0,
      newContacts: 0,
      converted: 0,
      wonDeals: 0,
      wonValue: 0,
      lastChat: null,
    })
  }
  return rows.sort((x, y) => y.spend - x.spend || y.chats - x.chats)
}

/** Ad rows rolled up to ad sets or campaigns ("Not from a tracked ad" for chats Meta has no spend for). */
export function groupRoi(rows: readonly RoiRow[], level: RoiLevel, untracked: string): RoiRow[] {
  if (level === 'ad') return [...rows]
  const map = new Map<string, RoiRow>()
  for (const r of rows) {
    const name = (level === 'campaign' ? r.campaignName : r.adsetName) ?? null
    const key = name ?? '__untracked__'
    const g = map.get(key)
    if (!g) {
      map.set(key, {
        ...r,
        key,
        name: name ?? untracked,
        ad: null,
        adId: null,
        adsetName: level === 'campaign' ? null : r.adsetName,
        campaignName: r.campaignName,
      })
      continue
    }
    g.spend += r.spend
    g.impressions += r.impressions
    g.adClicks += r.adClicks
    g.chats += r.chats
    g.leads += r.leads
    g.newContacts += r.newContacts
    g.converted += r.converted
    g.wonDeals += r.wonDeals
    g.wonValue += r.wonValue
    if (r.lastChat && (!g.lastChat || r.lastChat > g.lastChat)) g.lastChat = r.lastChat
  }
  return [...map.values()].sort((x, y) => y.spend - x.spend || y.chats - x.chats)
}

export interface RoiTotals {
  spend: number
  leads: number
  converted: number
  wonValue: number
}

export function roiTotals(rows: readonly RoiRow[]): RoiTotals {
  return rows.reduce<RoiTotals>(
    (t, r) => ({ spend: t.spend + r.spend, leads: t.leads + r.leads, converted: t.converted + r.converted, wonValue: t.wonValue + r.wonValue }),
    { spend: 0, leads: 0, converted: 0, wonValue: 0 },
  )
}

/** "3.4×" or "—". */
export function formatRoas(value: number | null): string {
  if (value == null) return '—'
  return `${value >= 10 ? Math.round(value) : Math.round(value * 10) / 10}×`
}

/** Money in the ad account's currency (₹ by default), no paise. */
export function formatMoney(n: number | null, currency: string | null | undefined): string {
  if (n == null) return '—'
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR', maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(Math.round(n))
  } catch {
    return `${currency ?? ''} ${Math.round(n)}`.trim()
  }
}
