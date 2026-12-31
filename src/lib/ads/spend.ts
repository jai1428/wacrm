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
  /** Leads Meta counted (Lead Gen forms and other lead results). */
  meta_leads: number
  /** Messaging conversations Meta says the ad started (WhatsApp, Messenger, Instagram). */
  meta_conversations: number
}

/** Meta's action types, best first: the first one present is used, so a lead isn't counted twice. */
const LEAD_ACTIONS = ['lead', 'onsite_conversion.lead_grouped', 'leadgen_grouped', 'offsite_conversion.fb_pixel_lead']
const CONVERSATION_ACTIONS = ['onsite_conversion.messaging_conversation_started_7d']

/** The count of the first of `types` found in an insights `actions` list. */
export function actionCount(actions: unknown, types: readonly string[]): number {
  if (!Array.isArray(actions)) return 0
  for (const type of types) {
    const hit = (actions as { action_type?: unknown; value?: unknown }[]).find((a) => a?.action_type === type)
    if (hit) {
      const n = Number(hit.value)
      return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
    }
  }
  return 0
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
      meta_leads: actionCount(r.actions, LEAD_ACTIONS),
      meta_conversations: actionCount(r.actions, CONVERSATION_ACTIONS),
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
  metaLeads: number
  metaConversations: number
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
  meta_leads: number
  meta_conversations: number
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
    t.meta_leads += s.meta_leads
    t.meta_conversations += s.meta_conversations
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
      metaLeads: t?.meta_leads ?? 0,
      metaConversations: t?.meta_conversations ?? 0,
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
      metaLeads: t.meta_leads,
      metaConversations: t.meta_conversations,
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
    g.metaLeads += r.metaLeads
    g.metaConversations += r.metaConversations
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
  metaLeads: number
  metaConversations: number
}

export function roiTotals(rows: readonly RoiRow[]): RoiTotals {
  return rows.reduce<RoiTotals>(
    (t, r) => ({
      spend: t.spend + r.spend,
      leads: t.leads + r.leads,
      converted: t.converted + r.converted,
      wonValue: t.wonValue + r.wonValue,
      metaLeads: t.metaLeads + r.metaLeads,
      metaConversations: t.metaConversations + r.metaConversations,
    }),
    { spend: 0, leads: 0, converted: 0, wonValue: 0, metaLeads: 0, metaConversations: 0 },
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

/** Meta keeps ad results for 37 months. */
export const HISTORY_MONTHS = 37

/**
 * Date ranges (oldest last) covering `fromDay`..`toDay` in pieces of about
 * `months` months, newest first, so a long history is read in short calls.
 */
export function historyChunks(fromDay: string, toDay: string, months = 4): { since: string; until: string }[] {
  const out: { since: string; until: string }[] = []
  const from = new Date(`${fromDay}T00:00:00Z`)
  let end = new Date(`${toDay}T00:00:00Z`)
  while (end >= from) {
    const start = new Date(end)
    start.setUTCMonth(start.getUTCMonth() - months)
    start.setUTCDate(start.getUTCDate() + 1)
    const since = start < from ? from : start
    out.push({ since: since.toISOString().slice(0, 10), until: end.toISOString().slice(0, 10) })
    end = new Date(since)
    end.setUTCDate(end.getUTCDate() - 1)
  }
  return out
}

/** The first day Meta still has results for, in the ad account's time zone. */
export function historyStart(timeZone: string | null | undefined, now = new Date()): string {
  const today = dayIn(timeZone, 0, now)
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - HISTORY_MONTHS)
  d.setUTCDate(d.getUTCDate() + 2) // a little inside Meta's limit
  return d.toISOString().slice(0, 10)
}
