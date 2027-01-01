// Meta Lead Ads (roadmap #72): Graph API calls, with the connected Page's
// access (needs leads_retrieval, pages_manage_metadata, pages_show_list,
// pages_read_engagement). Server only.

import { BRAND } from '@/lib/brand'
import { call, type FetchLike } from '@/lib/instagram/api'
import { fbApiBase } from '@/lib/messenger/api'

import type { FormQuestion, GraphLead } from './leads'

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

export const LEAD_FIELDS =
  'id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,is_organic'

/** Follows Facebook's paging, only ever to graph.facebook.com. */
function nextPage(next: unknown): string | null {
  if (typeof next !== 'string') return null
  try {
    const u = new URL(next)
    return u.protocol === 'https:' && u.hostname === 'graph.facebook.com' ? u.toString() : null
  } catch {
    return null
  }
}

export async function fetchLead(token: string, leadgenId: string, fetchImpl: FetchLike = fetch): Promise<GraphLead> {
  return call<GraphLead>(`${fbApiBase()}/${leadgenId}?fields=${LEAD_FIELDS}`, { headers: auth(token) }, fetchImpl)
}

export interface GraphForm {
  id: string
  name?: string
  status?: string
  leads_count?: number
  questions?: FormQuestion[]
}

/** The Page's lead forms (active and archived), newest first. */
export async function fetchForms(token: string, pageId: string, fetchImpl: FetchLike = fetch, maxPages = 5): Promise<GraphForm[]> {
  const out: GraphForm[] = []
  let url: string | null = `${fbApiBase()}/${pageId}/leadgen_forms?fields=id,name,status,leads_count,questions&limit=100`
  for (let i = 0; url && i < maxPages; i++) {
    const body: { data?: GraphForm[]; paging?: { next?: unknown } } = await call(url, { headers: auth(token) }, fetchImpl)
    out.push(...(body.data ?? []).filter((f) => /^\d{5,30}$/.test(String(f.id))))
    url = nextPage(body.paging?.next)
  }
  return out
}

/** A form's leads created after `sinceUnix`, oldest pages last. */
export async function fetchFormLeads(
  token: string,
  formId: string,
  sinceUnix: number,
  fetchImpl: FetchLike = fetch,
  maxPages = 20,
): Promise<GraphLead[]> {
  const filtering = encodeURIComponent(JSON.stringify([{ field: 'time_created', operator: 'GREATER_THAN', value: sinceUnix }]))
  const out: GraphLead[] = []
  let url: string | null = `${fbApiBase()}/${formId}/leads?fields=${LEAD_FIELDS}&filtering=${filtering}&limit=100`
  for (let i = 0; url && i < maxPages; i++) {
    const body: { data?: GraphLead[]; paging?: { next?: unknown } } = await call(url, { headers: auth(token) }, fetchImpl)
    out.push(...(body.data ?? []).filter((l) => /^\d{5,30}$/.test(String(l.id))))
    url = nextPage(body.paging?.next)
  }
  return out
}

/** Plain-language reasons for the errors people hit while connecting. */
export function explainLeadAdsError(err: unknown): string {
  const e = err as { message?: string; code?: number | null; status?: number }
  const msg = (e?.message ?? '').toLowerCase()
  if (e?.code === 190) return 'The Page access has expired or was removed. Replace it in Settings → Messenger.'
  if (msg.includes('leads_retrieval') || msg.includes('permission') || e?.code === 200 || e?.code === 10) {
    return 'The Page access is missing a permission for lead forms (leads_retrieval, pages_manage_ads, pages_manage_metadata). Generate a new Page access that includes them and replace it in Settings → Messenger.'
  }
  if (msg.includes('leads access') || msg.includes('crm')) {
    return `This Page limits which apps may read its leads. In Meta Business Suite → Settings → Leads access, allow the ${BRAND.name} app.`
  }
  return (e?.message || 'Facebook did not answer. Try again in a minute.').slice(0, 300)
}
