import { describe, expect, it, vi } from 'vitest'

import type { AdReportRow } from './report'
import {
  actionCount,
  buildRoiRows,
  historyChunks,
  historyStart,
  costPer,
  dayIn,
  formatMoney,
  formatRoas,
  groupRoi,
  normalizeAdAccountId,
  parseInsightRows,
  roas,
  roiTotals,
  type SpendRow,
} from './spend'
import { explainSpendError, fetchDailySpend } from './spend-api'

const ad = (over: Partial<AdReportRow>): AdReportRow => ({
  ad_key: over.source_id ?? 'k',
  source_id: null,
  headline: null,
  source_url: null,
  thumbnail_url: null,
  media_type: null,
  clicks: 0,
  leads: 0,
  new_contacts: 0,
  converted: 0,
  won_deals: 0,
  won_value: 0,
  first_click: '2026-12-01T00:00:00Z',
  last_click: '2026-12-20T00:00:00Z',
  ...over,
})

const spend = (over: Partial<SpendRow>): SpendRow => ({
  day: '2026-12-20',
  ad_id: '111',
  ad_name: 'Diwali reel',
  adset_id: 's1',
  adset_name: 'Kolkata 25-45',
  campaign_id: 'c1',
  campaign_name: 'Diwali leads',
  spend: 0,
  impressions: 0,
  clicks: 0,
  meta_leads: 0,
  meta_conversations: 0,
  ...over,
})

describe('normalizeAdAccountId', () => {
  it('accepts act_ ids, bare ids and pasted text', () => {
    expect(normalizeAdAccountId('act_1234567890')).toBe('1234567890')
    expect(normalizeAdAccountId(' 1234567890 ')).toBe('1234567890')
    expect(normalizeAdAccountId('https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=1234567890')).toBe('1234567890')
    expect(normalizeAdAccountId('act_12')).toBeNull()
    expect(normalizeAdAccountId(42)).toBeNull()
  })
})

describe('parseInsightRows', () => {
  it('reads Meta rows and drops malformed ones', () => {
    const rows = parseInsightRows([
      { ad_id: '111', ad_name: 'Diwali reel', adset_id: 's1', adset_name: 'A', campaign_id: 'c1', campaign_name: 'C', spend: '125.456', impressions: '9000', clicks: '310', date_start: '2026-12-20' },
      { ad_id: 'nope', spend: '1', date_start: '2026-12-20' },
      { ad_id: '222', spend: '-5', date_start: 'yesterday' },
      { ad_id: '333', spend: 'abc', date_start: '2026-12-21' },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ ad_id: '111', day: '2026-12-20', spend: 125.46, impressions: 9000, clicks: 310 })
    expect(rows[1]).toMatchObject({ ad_id: '333', spend: 0 })
    expect(parseInsightRows(null)).toEqual([])
  })
})

describe('dayIn', () => {
  it('uses the ad account time zone, India by default', () => {
    const now = new Date('2026-12-30T20:00:00Z') // 31 Dec 01:30 in India
    expect(dayIn('Asia/Kolkata', 0, now)).toBe('2026-12-31')
    expect(dayIn('America/Los_Angeles', 0, now)).toBe('2026-12-30')
    expect(dayIn(null, 1, now)).toBe('2026-12-30')
    expect(dayIn('Not/AZone', 0, now)).toBe('2026-12-31')
  })
})

describe('return on ad spend', () => {
  const ads = [
    ad({ source_id: '111', headline: 'Old headline', clicks: 40, leads: 30, new_contacts: 25, converted: 5, won_deals: 3, won_value: 30000 }),
    ad({ ad_key: 'no-id', source_id: null, headline: 'Boosted post', clicks: 4, leads: 4 }),
  ]
  const rows = [
    spend({ day: '2026-12-19', spend: 2000, impressions: 5000, clicks: 100, ad_name: 'Diwali reel v1' }),
    spend({ day: '2026-12-20', spend: 3000, impressions: 7000, clicks: 150 }),
    spend({ ad_id: '222', ad_name: 'Winter offer', adset_name: 'Delhi', spend: 1500 }),
    spend({ ad_id: '333', ad_name: 'Paused ad', spend: 0 }),
  ]

  it('joins chats and sales to spend per ad, keeping ads that spent but brought no chats', () => {
    const roi = buildRoiRows(ads, rows)
    expect(roi.map((r) => r.name)).toEqual(['Diwali reel', 'Winter offer', 'Boosted post'])
    const diwali = roi[0]
    expect(diwali).toMatchObject({ spend: 5000, impressions: 12000, adClicks: 250, chats: 40, leads: 30, converted: 5, wonValue: 30000 })
    expect(diwali.campaignName).toBe('Diwali leads')
    expect(roi[1]).toMatchObject({ spend: 1500, chats: 0, ad: null })
    expect(roi[2]).toMatchObject({ spend: 0, chats: 4, adId: null })
  })

  it('rolls up to ad sets and campaigns', () => {
    const roi = buildRoiRows(ads, rows)
    const camps = groupRoi(roi, 'campaign', 'No ad spend')
    expect(camps.map((c) => [c.name, c.spend, c.leads])).toEqual([
      ['Diwali leads', 6500, 30],
      ['No ad spend', 0, 4],
    ])
    const sets = groupRoi(roi, 'adset', 'No ad spend')
    expect(sets.map((c) => c.name)).toEqual(['Kolkata 25-45', 'Delhi', 'No ad spend'])
    expect(groupRoi(roi, 'ad', 'x')).toHaveLength(3)
  })

  it('works out cost per lead, cost per sale and ROAS', () => {
    const t = roiTotals(buildRoiRows(ads, rows))
    expect(t).toEqual({ spend: 6500, leads: 34, converted: 5, wonValue: 30000, metaLeads: 0, metaConversations: 0 })
    expect(costPer(6500, 34)).toBeCloseTo(191.18, 1)
    expect(costPer(6500, 0)).toBeNull()
    expect(costPer(0, 10)).toBeNull()
    expect(formatRoas(roas(30000, 6500))).toBe('4.6×')
    expect(formatRoas(roas(300000, 6500))).toBe('46×')
    expect(formatRoas(roas(100, 0))).toBe('—')
  })

  it('formats money in the ad account currency', () => {
    expect(formatMoney(191.18, 'INR')).toBe('₹191')
    expect(formatMoney(12.6, 'USD')).toContain('13')
    expect(formatMoney(null, 'INR')).toBe('—')
  })
})

describe('Marketing API calls', () => {
  it('explains missing permissions and expired access in plain words', () => {
    expect(explainSpendError({ error: { code: 200, message: 'Requires ads_read permission' } }, 403)).toMatch(/ads_read/)
    expect(explainSpendError({ error: { code: 190, message: 'Session expired' } }, 400)).toMatch(/expired/)
    expect(explainSpendError({ error: { code: 100, message: 'Object with ID act_1 does not exist' } }, 400)).toMatch(/can’t find this ad account/)
    expect(explainSpendError(null, 500)).toBe('Meta returned 500')
  })

  it('follows only Meta next-page links and collects every page', async () => {
    const pages = [
      { data: [{ ad_id: '111', spend: '10', date_start: '2026-12-20' }], paging: { next: 'https://graph.facebook.com/v21.0/next-page' } },
      { data: [{ ad_id: '222', spend: '20', date_start: '2026-12-20' }], paging: { next: 'https://evil.example/steal' } },
    ]
    const calls: string[] = []
    const fake = vi.fn(async (url: string) => {
      calls.push(url)
      return new Response(JSON.stringify(pages[calls.length - 1]), { status: 200 })
    }) as unknown as typeof fetch
    const res = await fetchDailySpend('1234567890', 'x', '2026-12-01', '2026-12-30', fake)
    expect(res.ok && res.rows.map((r) => r.ad_id)).toEqual(['111', '222'])
    expect(calls).toHaveLength(2)
    expect(calls[0]).toContain('/act_1234567890/insights?')
    expect(decodeURIComponent(calls[0])).toContain('"since":"2026-12-01"')
  })
})

describe('Meta results and full history', () => {
  it("counts Meta's leads once and conversations started", () => {
    const actions = [
      { action_type: 'leadgen_grouped', value: '7' },
      { action_type: 'lead', value: '5' },
      { action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '3' },
    ]
    expect(actionCount(actions, ['lead', 'leadgen_grouped'])).toBe(5)
    expect(actionCount([{ action_type: 'leadgen_grouped', value: '7' }], ['lead', 'leadgen_grouped'])).toBe(7)
    expect(actionCount(null, ['lead'])).toBe(0)
    const [row] = parseInsightRows([{ ad_id: '111', spend: '100', date_start: '2026-12-20', actions }])
    expect(row).toMatchObject({ meta_leads: 5, meta_conversations: 3 })
  })

  it('adds Meta leads up per ad and per campaign', () => {
    const roi = buildRoiRows([], [
      spend({ day: '2026-12-19', spend: 100, meta_leads: 2 }),
      spend({ day: '2026-12-20', spend: 50, meta_leads: 1, meta_conversations: 4 }),
    ])
    expect(roi[0]).toMatchObject({ metaLeads: 3, metaConversations: 4 })
    expect(groupRoi(roi, 'campaign', 'x')[0].metaLeads).toBe(3)
    expect(roiTotals(roi)).toMatchObject({ metaLeads: 3, metaConversations: 4, spend: 150 })
  })

  it('splits 37 months into short ranges, newest first, with no gaps or overlaps', () => {
    const chunks = historyChunks('2024-01-01', '2026-12-31', 4)
    expect(chunks[0].until).toBe('2026-12-31')
    expect(chunks[chunks.length - 1].since).toBe('2024-01-01')
    for (let i = 1; i < chunks.length; i++) {
      const prevSince = new Date(`${chunks[i - 1].since}T00:00:00Z`)
      const until = new Date(`${chunks[i].until}T00:00:00Z`)
      expect(prevSince.getTime() - until.getTime()).toBe(86_400_000)
    }
    expect(historyChunks('2026-12-31', '2026-12-30')).toEqual([])
  })

  it('starts the history just inside Meta’s 37-month limit', () => {
    expect(historyStart('Asia/Kolkata', new Date('2026-12-31T06:00:00Z'))).toBe('2023-12-03')
  })
})

