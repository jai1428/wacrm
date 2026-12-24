export interface AdReportRow {
  ad_key: string
  source_id: string | null
  headline: string | null
  source_url: string | null
  thumbnail_url: string | null
  media_type: string | null
  clicks: number
  leads: number
  new_contacts: number
  converted: number
  won_deals: number
  won_value: number | string
  first_click: string
  last_click: string
}

export interface AdTotals {
  clicks: number
  leads: number
  newContacts: number
  converted: number
  wonValue: number
}

export function adTotals(rows: AdReportRow[]): AdTotals {
  return rows.reduce<AdTotals>(
    (t, r) => ({
      clicks: t.clicks + Number(r.clicks),
      leads: t.leads + Number(r.leads),
      newContacts: t.newContacts + Number(r.new_contacts),
      converted: t.converted + Number(r.converted),
      wonValue: t.wonValue + Number(r.won_value),
    }),
    { clicks: 0, leads: 0, newContacts: 0, converted: 0, wonValue: 0 },
  )
}

/** The name to show for an ad: its headline, else its Meta ad id. */
export function adName(row: Pick<AdReportRow, 'headline' | 'source_id'>): string {
  const h = row.headline?.trim()
  if (h) return h
  return row.source_id ? `Ad ${row.source_id}` : 'Unnamed ad'
}

export function conversionRate(converted: number, leads: number): string {
  return leads > 0 ? `${Math.round((converted / leads) * 100)}%` : '—'
}

const INR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0, minimumFractionDigits: 0 })

export function formatRupees(n: number): string {
  return INR.format(Math.round(n))
}
