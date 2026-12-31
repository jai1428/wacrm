// Ad spend (roadmap #61): Meta Marketing API calls (needs ads_read).

import { metaApiBase } from '@/lib/whatsapp/meta-version'
import { parseInsightRows, type SpendRow } from './spend'

type FetchLike = typeof fetch

export interface AdAccountInfo {
  name: string | null
  currency: string | null
  timezone: string | null
}

/** Short, readable text for a failed Marketing API call. */
export function explainSpendError(body: unknown, status: number): string {
  const err = (body as { error?: { message?: string; error_user_msg?: string; code?: number } } | null)?.error
  const text = err?.error_user_msg || err?.message || `Meta returned ${status}`
  if (err?.code === 190) return 'The Meta access has expired or was removed. Connect again with a fresh one.'
  if (err?.code === 200 || err?.code === 10 || err?.code === 272 || /permission|ads_read|ads_management/i.test(text)) {
    return 'Meta refused: this access needs the ads_read permission and a role on this ad account (Business settings → Ad accounts → assign the system user or person).'
  }
  if (err?.code === 100 && /does not exist|cannot be loaded|missing permissions/i.test(text)) {
    return 'Meta can’t find this ad account with this access. Check the ad account ID, and that the access has a role on it.'
  }
  if (err?.code === 17 || err?.code === 4 || err?.code === 80004) return 'Meta is limiting requests for this ad account. Try again in a few minutes.'
  return text.slice(0, 300)
}

async function get(url: string, bearer: string, fetchImpl: FetchLike) {
  const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${bearer}` }, cache: 'no-store' })
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
  return { ok: res.ok, status: res.status, body }
}

export async function fetchAdAccount(
  adAccountId: string,
  bearer: string,
  fetchImpl: FetchLike = fetch
): Promise<{ ok: true; info: AdAccountInfo } | { ok: false; error: string }> {
  const r = await get(`${metaApiBase()}/act_${adAccountId}?fields=name,currency,timezone_name,account_status`, bearer, fetchImpl)
  if (!r.ok || !r.body) return { ok: false, error: explainSpendError(r.body, r.status) }
  const b = r.body
  return {
    ok: true,
    info: {
      name: typeof b.name === 'string' ? b.name.slice(0, 200) : null,
      currency: typeof b.currency === 'string' && /^[A-Z]{3}$/.test(b.currency) ? b.currency : null,
      timezone: typeof b.timezone_name === 'string' ? b.timezone_name.slice(0, 64) : null,
    },
  }
}

const FIELDS = 'ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,clicks,actions'
const MAX_PAGES = 20

/** Spend per ad per day between two dates (inclusive), following Meta's pages. */
export async function fetchDailySpend(
  adAccountId: string,
  bearer: string,
  since: string,
  until: string,
  fetchImpl: FetchLike = fetch
): Promise<{ ok: true; rows: SpendRow[] } | { ok: false; error: string }> {
  const params = new URLSearchParams({
    level: 'ad',
    time_increment: '1',
    time_range: JSON.stringify({ since, until }),
    fields: FIELDS,
    limit: '500',
  })
  let url: string | null = `${metaApiBase()}/act_${adAccountId}/insights?${params}`
  const rows: SpendRow[] = []
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const r = await get(url, bearer, fetchImpl)
    if (!r.ok || !r.body) return { ok: false, error: explainSpendError(r.body, r.status) }
    rows.push(...parseInsightRows(r.body.data))
    const next = (r.body.paging as { next?: unknown } | undefined)?.next
    // Only follow Meta's own next-page links.
    url = typeof next === 'string' && next.startsWith('https://graph.facebook.com/') ? next : null
  }
  return { ok: true, rows }
}
