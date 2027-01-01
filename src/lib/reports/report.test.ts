import { describe, expect, it } from 'vitest'
import {
  costPer,
  funnel,
  memberConversion,
  parseBusinessReport,
  parseTeamReport,
  percent,
  returnMultiple,
  sameMoney,
  sortMembers,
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
