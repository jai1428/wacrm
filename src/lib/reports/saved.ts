/**
 * Saved reports (roadmap #74): what a saved view keeps is the page
 * address of the Reports page (tab, period, compare and cohort choices).
 * Only these settings are kept, each checked, so a saved view can never
 * carry anything else.
 */

import { isDateString, isPreset } from './period'

export const REPORT_TABS = ['business', 'team', 'compare', 'stages', 'health'] as const
export type ReportTab = (typeof REPORT_TABS)[number]

export const COMPARE_AGAINST = ['previous', 'lastYear', 'custom'] as const
export const COHORT_MONTHS = [3, 6, 12] as const

export interface SavedParams {
  tab?: ReportTab
  period?: string
  from?: string
  to?: string
  vs?: (typeof COMPARE_AGAINST)[number]
  vsFrom?: string
  vsTo?: string
  months?: number
}

export function pickSavedParams(search: URLSearchParams | Record<string, unknown>): SavedParams {
  const get = (k: string): unknown => (search instanceof URLSearchParams ? search.get(k) : search[k])
  const out: SavedParams = {}
  const tab = get('tab')
  if (typeof tab === 'string' && (REPORT_TABS as readonly string[]).includes(tab)) out.tab = tab as ReportTab
  const period = get('period')
  if (isPreset(period)) {
    out.period = period
    if (period === 'custom') {
      const from = get('from')
      const to = get('to')
      if (isDateString(from) && isDateString(to) && from <= to) {
        out.from = from
        out.to = to
      } else delete out.period
    }
  }
  const vs = get('vs')
  if (typeof vs === 'string' && (COMPARE_AGAINST as readonly string[]).includes(vs)) {
    out.vs = vs as SavedParams['vs']
    if (vs === 'custom') {
      const a = get('vsFrom')
      const b = get('vsTo')
      if (isDateString(a) && isDateString(b) && a <= b) {
        out.vsFrom = a
        out.vsTo = b
      }
    }
  }
  const months = Number(get('months'))
  if ((COHORT_MONTHS as readonly number[]).includes(months)) out.months = months
  return out
}

/** The Reports page address for a saved view. */
export function savedSearch(params: unknown): string {
  const p = pickSavedParams(params && typeof params === 'object' ? (params as Record<string, unknown>) : {})
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(p)) if (v != null && !(k === 'tab' && v === 'business')) q.set(k, String(v))
  return q.toString()
}
