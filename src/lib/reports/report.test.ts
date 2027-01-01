import { describe, expect, it } from 'vitest'
import {
  costPer,
  findTarget,
  funnel,
  memberConversion,
  parseBusinessReport,
  parseDrill,
  parseTargets,
  parseTeamReport,
  parseTrend,
  peak,
  percent,
  progress,
  returnMultiple,
  sameMoney,
  sortMembers,
  targetForPeriod,
  teamTotals,
  toCsv,
  totalSpend,
  type MemberRow,
} from './report'

const member = (over: Partial<MemberRow>): MemberRow => ({
  userId: 'u', name: 'A', avatarUrl: null, role: 'agent', openChats: 0, newChats: 0, replies: 0, answered: 0,
  medianMinutes: null, overTarget: 0, untouched: 0, followUpsDue: 0, followUpsOverdue: 0, followUpsSet: 0,
  outcomes: 0, converted: 0, dealsWon: 0, wonValue: 0, dealsLost: 0, openValue: 0, calls: 0, callMinutes: 0,
  ...over,
})

describe('business report', () => {
  it('reads numbers that Postgres sends as strings', () => {
    const r = parseBusinessReport({
      currency: 'INR',
      current: { leads: 3, revenue: '25000.00', adSpend: '2200.00', messageFees: '85.00' },
      previous: null,
      openPipeline: { deals: 1, value: '12000.00' },
      bySource: [{ source: 'whatsapp_ad', leads: 1, revenue: '0' }],
      byCampaign: [{ key: 'c1', name: 'Elevator', spend: '1500.00', leads: 1 }],
      pipeline: [{ pipeline: 'Sales', stage: 'Quote', deals: 1, value: '12000.00' }],
    })
    expect(r.current.revenue).toBe(25000)
    expect(r.current.replied).toBe(0)
    expect(r.previous.leads).toBe(0)
    expect(r.openPipeline.value).toBe(12000)
    expect(r.byCampaign[0].spend).toBe(1500)
    expect(r.walletCurrency).toBe('INR')
    expect(r.adCurrency).toBeNull()
  })

  it('works out rates, costs and returns safely', () => {
    expect(percent(1, 3)).toBe(33)
    expect(percent(1, 0)).toBeNull()
    expect(costPer(1500, 3)).toBe(500)
    expect(costPer(1500, 0)).toBeNull()
    expect(costPer(0, 3)).toBeNull()
    expect(returnMultiple(25000, 2285)).toBe(10.9)
    expect(returnMultiple(100, 0)).toBeNull()
    expect(totalSpend({ adSpend: 2200, messageFees: 85, aiSpend: 5.005 })).toBe(2290.01)
  })

  it('adds money only in one currency', () => {
    expect(sameMoney({ currency: 'INR', adCurrency: 'INR', walletCurrency: 'INR' })).toBe(true)
    expect(sameMoney({ currency: 'INR', adCurrency: null, walletCurrency: 'INR' })).toBe(true)
    expect(sameMoney({ currency: 'USD', adCurrency: 'USD', walletCurrency: 'INR' })).toBe(false)
    expect(sameMoney({ currency: 'INR', adCurrency: 'USD', walletCurrency: 'INR' })).toBe(false)
  })

  it('builds the funnel', () => {
    const t = parseBusinessReport({ current: { leads: 10, replied: 8, inPipeline: 4, wonLeads: 1 } }).current
    expect(funnel(t)).toEqual([
      { step: 'leads', count: 10, ofLeads: null, ofPrevious: null },
      { step: 'replied', count: 8, ofLeads: 80, ofPrevious: 80 },
      { step: 'inPipeline', count: 4, ofLeads: 40, ofPrevious: 50 },
      { step: 'wonLeads', count: 1, ofLeads: 10, ofPrevious: 25 },
    ])
  })

  it('writes CSV with risky cells neutralised', () => {
    expect(toCsv(['Name', 'Leads'], [['=cmd', 3], ['A, B', 1]])).toBe("Name,Leads\r\n'=cmd,3\r\n\"A, B\",1")
  })
})

describe('team report', () => {
  it('reads members, teams and the manager-only parts', () => {
    const r = parseTeamReport({
      manager: true,
      replyTargetMinutes: 10,
      members: [{ userId: 'a', name: 'Olivia', medianMinutes: '2.0', wonValue: '25000.00' }],
      teams: [{ id: 't', name: 'Sales', memberIds: ['a'], medianMinutes: null }],
      unassigned: { openChats: 1, untouched: 2, followUpsOverdue: 0 },
      ai: { replies: 4 },
    })
    expect(r.members[0].medianMinutes).toBe(2)
    expect(r.members[0].wonValue).toBe(25000)
    expect(r.teams[0].memberIds).toEqual(['a'])
    expect(r.unassigned?.untouched).toBe(2)
    expect(r.ai?.replies).toBe(4)
    const agent = parseTeamReport({ manager: false, members: [], teams: [], unassigned: null, ai: null })
    expect(agent.manager).toBe(false)
    expect(agent.unassigned).toBeNull()
    expect(agent.replyTargetMinutes).toBe(5)
  })

  it('adds up teams from their members', () => {
    const members = [
      member({ userId: 'a', newChats: 5, dealsWon: 2, wonValue: 1000 }),
      member({ userId: 'b', newChats: 3, followUpsOverdue: 4 }),
      member({ userId: 'c', newChats: 9 }),
    ]
    const [t] = teamTotals({ members, teams: [{ id: 't', name: 'North', memberIds: ['a', 'b', 'gone'], medianMinutes: 7 }] })
    expect(t).toMatchObject({ members: 2, newChats: 8, dealsWon: 2, wonValue: 1000, followUpsOverdue: 4, medianMinutes: 7 })
  })

  it('sorts the leaderboard', () => {
    const members = [
      member({ userId: 'a', name: 'Asha', medianMinutes: 12, dealsWon: 1, newChats: 10 }),
      member({ userId: 'b', name: 'Bilal', medianMinutes: 3, dealsWon: 1, newChats: 2 }),
      member({ userId: 'c', name: 'Chen', medianMinutes: null }),
    ]
    expect(sortMembers(members, 'medianMinutes').map((m) => m.userId)).toEqual(['b', 'a', 'c'])
    expect(sortMembers(members, 'conversion').map((m) => m.userId)).toEqual(['b', 'a', 'c'])
    expect(sortMembers(members, 'dealsWon').map((m) => m.userId)).toEqual(['a', 'b', 'c'])
    expect(memberConversion(members[1])).toBe(50)
  })
})


describe('trend, drill-down and targets', () => {
  it('reads the trend', () => {
    const t = parseTrend({ unit: 'week', points: [{ t: '2026-12-28', leads: '3', revenue: '25000.00' }, { t: '2027-01-04', leads: 5 }] })
    expect(t.unit).toBe('week')
    expect(t.points[0].revenue).toBe(25000)
    expect(t.points[1].dealsWon).toBe(0)
    expect(peak(t.points, 'leads')?.t).toBe('2027-01-04')
    expect(peak(t.points, 'adSpend')).toBeNull()
    expect(parseTrend(null).points).toEqual([])
  })

  it('reads a drill-down list', () => {
    const d = parseDrill({ kind: 'deals', total: '2', rows: [{ dealId: 'x', title: 'Order', value: '500.00', name: 'Sita' }] })
    expect(d.kind).toBe('deals')
    expect(d.total).toBe(2)
    expect(d.rows[0].value).toBe(500)
    expect(parseDrill({ rows: [{ contactId: 'c', name: '' }] }).rows[0].name).toBeNull()
  })

  it('reads targets and finds the right one', () => {
    const t = parseTargets([
      { user_id: null, metric: 'revenue', monthly: '100000.00' },
      { user_id: 'u', metric: 'deals_won', monthly: 12 },
      { user_id: 'u', metric: 'other', monthly: 1 },
    ])
    expect(t).toHaveLength(2)
    expect(findTarget(t, 'revenue')).toBe(100000)
    expect(findTarget(t, 'deals_won', 'u')).toBe(12)
    expect(findTarget(t, 'deals_won')).toBeNull()
  })

  it('scales a monthly target to the period', () => {
    expect(targetForPeriod(3000, '2027-01-01', '2027-01-31')).toBe(3000)
    expect(targetForPeriod(3100, '2027-01-01', '2027-01-15')).toBe(1500)
    expect(targetForPeriod(2800, '2027-02-01', '2027-02-14')).toBe(1400)
    // 17 days of December (31) + 15 days of January (31)
    expect(targetForPeriod(3100, '2026-12-15', '2027-01-15')).toBe(3200)
    expect(targetForPeriod(1200, '2026-01-01', '2026-12-31')).toBe(14400)
    expect(progress(62, 100)).toBe(62)
    expect(progress(5, null)).toBeNull()
  })
})

describe('workspace health', () => {
  it('reads wallets and health numbers', async () => {
    const { parseHealth } = await import('./report')
    const h = parseHealth({
      creditPriceInr: '1.00',
      wallets: { message: { balance: '1250.00', used30d: '85.00' }, ai: { topupCredits: '250.00', planCredits: 40, planAllowance: 100 } },
      number: null,
      messages: { failed: 1, topErrors: [{ code: 131042, title: 'Payment issue', count: 1 }] },
      outgoingWebhooks: [{ host: 'hooks.example.com', active: true, failures: 3 }],
    })
    expect(h.creditPriceInr).toBe(1)
    expect(h.wallets.message.balance).toBe(1250)
    expect(h.wallets.ai.topupCredits + h.wallets.ai.planCredits).toBe(290)
    expect(h.messages.topErrors[0].code).toBe(131042)
    expect(h.broadcasts.count).toBe(0)
    expect(h.flows.runs).toBe(0)
    expect(h.outgoingWebhooks[0].failures).toBe(3)
    expect(h.number).toBeNull()
  })

  it('works out days left and low balance', async () => {
    const { daysLeft, lowBalance } = await import('./report')
    expect(daysLeft(1250, 85)).toBe(441)
    expect(daysLeft(100, 0)).toBeNull()
    expect(daysLeft(10, 300)).toBe(1)
    expect(lowBalance(0, 0)).toBe(true)
    expect(lowBalance(10, 300)).toBe(true)
    expect(lowBalance(1250, 85)).toBe(false)
    expect(lowBalance(50, 0)).toBe(false)
  })
})

describe('compare, stages and cohorts', () => {
  it('compares and pairs rows', async () => {
    const { changePct, pairRows } = await import('./report')
    expect(changePct(150, 100)).toBe(50)
    expect(changePct(50, 100)).toBe(-50)
    expect(changePct(5, 0)).toBeNull()
    const rowsOut = pairRows(
      [{ k: 'a', n: 5 }, { k: 'b', n: 1 }],
      [{ k: 'b', n: 9 }, { k: 'c', n: 2 }],
      (x) => x.k,
      (x) => x.n,
    )
    expect(rowsOut.map((r) => r.key)).toEqual(['b', 'a', 'c'])
    expect(rowsOut[0].a?.n).toBe(1)
    expect(rowsOut[2].a).toBeNull()
  })

  it('reads stage timing and finds the slow and leaky stages', async () => {
    const { parseStages, leakiestStage, slowestStage } = await import('./report')
    const r = parseStages({
      pipelines: [{ id: 'p', name: 'Sales', stages: [
        { id: 'a', name: 'New', medianDays: '1.5', lost: 3 },
        { id: 'b', name: 'Quote', medianDays: '6.0', lost: 1 },
        { id: 'c', name: 'Won', medianDays: null },
      ] }],
    })
    expect(r.pipelines[0].stages[1].medianDays).toBe(6)
    expect(slowestStage(r.pipelines[0])?.name).toBe('Quote')
    expect(leakiestStage(r.pipelines[0])?.name).toBe('New')
    expect(leakiestStage({ ...r.pipelines[0], stages: [] })).toBeNull()
  })

  it('reads cohorts and knows when a window is complete', async () => {
    const { parseCohorts, cohortReady } = await import('./report')
    const c = parseCohorts({ months: [{ month: '2026-12-01', ageDays: 31, leads: '10', won30: 2, medianReplyHours: '3.5' }] })
    expect(c.months[0].leads).toBe(10)
    expect(c.months[0].medianReplyHours).toBe(3.5)
    // 1 Jan: a lead from 31 Dec has had 1 day, so no window is complete yet.
    expect(cohortReady(c.months[0], 30)).toBe(false)
    // 31 Dec + 30 days = 30 Jan, which is 60 days after 1 Dec.
    expect(cohortReady({ month: '2026-12-01', ageDays: 60 }, 30)).toBe(true)
    expect(cohortReady({ month: '2026-12-01', ageDays: 59 }, 30)).toBe(false)
    expect(cohortReady({ month: '2026-02-01', ageDays: 57 }, 30)).toBe(true)
  })

  it('shifts a period back a year', async () => {
    const { sameLastYear } = await import('./period')
    expect(sameLastYear({ from: '2026-12-03', to: '2027-01-01' })).toEqual({ from: '2025-12-03', to: '2026-01-01' })
    expect(sameLastYear({ from: '2028-02-01', to: '2028-02-29' })).toEqual({ from: '2027-02-01', to: '2027-02-28' })
  })
})
