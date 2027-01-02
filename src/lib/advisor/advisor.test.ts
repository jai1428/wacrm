import { describe, expect, it } from 'vitest'

import type { BusinessReport, HealthReport, MemberRow, StagesReport, TeamReport } from '@/lib/reports/report'
import type { TemplatePerformanceData, TemplateStatRow } from '@/lib/templates/performance'
import {
  MAX_TIPS,
  advisorFacts,
  advisorPrompt,
  advisorSignals,
  askPrompt,
  parseAdvice,
  parseAdvisorReport,
  quickTips,
  sourceName,
  type AdvisorInput,
} from './advisor'

const totals = (o: Partial<BusinessReport['current']> = {}): BusinessReport['current'] => ({
  leads: 0, replied: 0, inPipeline: 0, wonLeads: 0, adLeads: 0, dealsWon: 0, revenue: 0, adSpend: 0, messageFees: 0, aiCredits: 0, aiSpend: 0, ...o,
})

function business(o: Partial<BusinessReport> = {}): BusinessReport {
  return {
    from: '2026-12-01', to: '2026-12-30', currency: 'INR', adCurrency: null, walletCurrency: 'INR',
    current: totals(), previous: totals(), openPipeline: { deals: 0, value: 0 }, otherCurrencyDeals: 0,
    bySource: [], byCampaign: [], pipeline: [], ...o,
  }
}

function member(o: Partial<MemberRow> = {}): MemberRow {
  return {
    userId: 'u1', name: 'Asha', avatarUrl: null, role: 'agent', openChats: 0, newChats: 0, replies: 0, answered: 0, medianMinutes: null,
    overTarget: 0, untouched: 0, followUpsDue: 0, followUpsOverdue: 0, followUpsSet: 0, outcomes: 0, converted: 0, dealsWon: 0,
    wonValue: 0, dealsLost: 0, openValue: 0, calls: 0, callMinutes: 0, ...o,
  }
}

function team(members: MemberRow[], o: Partial<TeamReport> = {}): TeamReport {
  return { from: '2026-12-01', to: '2026-12-30', currency: 'INR', replyTargetMinutes: 15, manager: true, members, teams: [], unassigned: null, ai: null, ...o }
}

function health(o: { balance?: number; used30d?: number; failed?: number; outgoing?: number; status?: string | null; quality?: string | null } = {}): HealthReport {
  return {
    creditPriceInr: null,
    wallets: {
      message: { balance: o.balance ?? 5000, usedPeriod: 0, used30d: o.used30d ?? 100, lastTopupAt: null },
      ai: { topupCredits: 1000, planCredits: 0, planAllowance: 0, usedPeriod: 0, used30d: 10, lastTopupAt: null },
    },
    number: { status: o.status ?? 'connected', connectedAt: null, registrationError: null, quality: o.quality ?? 'GREEN', qualityAt: null },
    broadcasts: { count: 0, recipients: 0, sent: 0, delivered: 0, read: 0, replied: 0, failed: 0, paused: 0, topErrors: [] },
    messages: { outgoing: o.outgoing ?? 0, failed: o.failed ?? 0, topErrors: o.failed ? [{ code: 131042, title: 'Payment issue', count: o.failed }] : [] },
    automations: { runs: 0, failed: 0, partial: 0, top: [] },
    flows: { runs: 0, completed: 0, handedOff: 0, timedOut: 0, failed: 0 },
    incomingHooks: { received: 0, errors: 0, partial: 0, off: 0 },
    outgoingWebhooks: [],
    leadForms: { received: 0, errors: 0, noPhone: 0, partial: 0, off: 0 },
    ai: { calls: 0, failed: 0, blocked: 0 },
  }
}

function tpl(name: string, o: Partial<TemplateStatRow> = {}): TemplateStatRow {
  return {
    name, language: 'en', templateId: null, category: 'MARKETING', headerType: null, buttons: [], bodyLength: 120, quality: null, status: 'APPROVED',
    sent: 200, failed: 0, delivered: 200, read: 150, replied: 20, clicked: 0, optOuts: 0, converted: 0, charged: null, costInr: null, ...o,
  }
}

const empty: AdvisorInput = { business: null, team: null, health: null, stages: null, templates: null }
const kinds = (input: AdvisorInput) => advisorSignals(input).map((s) => s.kind)

describe('advisorSignals', () => {
  it('finds nothing in an empty workspace', () => {
    expect(advisorSignals(empty)).toEqual([])
  })

  it('flags leads waiting for a reply, unassigned leads and overdue follow-ups', () => {
    const s = advisorSignals({
      ...empty,
      team: team([member({ untouched: 6, followUpsOverdue: 2 }), member({ userId: 'u2', untouched: 1 })], { unassigned: { openChats: 3, untouched: 2, followUpsOverdue: 1 } }),
    })
    const untouched = s.find((x) => x.kind === 'untouched_leads')
    expect(untouched).toMatchObject({ severity: 'high', values: { count: 7 }, href: '/inbox?filter=waiting' })
    expect(s.find((x) => x.kind === 'unassigned_leads')).toMatchObject({ severity: 'medium', values: { count: 2 } })
    expect(s.find((x) => x.kind === 'overdue_follow_ups')).toMatchObject({ values: { count: 3 } })
  })

  it('names the slowest teammate over the reply target, with enough chats answered', () => {
    const s = advisorSignals({
      ...empty,
      team: team([
        member({ userId: 'a', name: 'Fast', answered: 10, medianMinutes: 5 }),
        member({ userId: 'b', name: 'Slow', answered: 10, medianMinutes: 50 }),
        member({ userId: 'c', name: 'Few', answered: 2, medianMinutes: 300 }),
      ]),
    })
    const slow = s.find((x) => x.kind === 'slow_replies')
    expect(slow).toMatchObject({ id: 'slow_replies:b', severity: 'high', values: { name: 'Slow', minutes: 50, target: 15 } })
  })

  it('compares leads and revenue with the period before only when there is enough to compare', () => {
    expect(kinds({ ...empty, business: business({ current: totals({ leads: 4 }), previous: totals({ leads: 8 }) }) })).not.toContain('leads_down')
    const down = advisorSignals({ ...empty, business: business({ current: totals({ leads: 20, replied: 18 }), previous: totals({ leads: 40 }) }) })
    expect(down.find((x) => x.kind === 'leads_down')).toMatchObject({ values: { now: 20, before: 40, change: 50 } })
    const up = advisorSignals({
      ...empty,
      business: business({ current: totals({ leads: 60, replied: 60, revenue: 90000, dealsWon: 6 }), previous: totals({ leads: 40, revenue: 50000, dealsWon: 4 }) }),
    })
    expect(up.map((x) => x.kind)).toEqual(expect.arrayContaining(['leads_up', 'revenue_up']))
    expect(up.find((x) => x.kind === 'revenue_up')?.values.now).toContain('90,000')
  })

  it('flags a low reply rate', () => {
    const s = advisorSignals({ ...empty, business: business({ current: totals({ leads: 40, replied: 16 }) }) })
    expect(s.find((x) => x.kind === 'low_reply_rate')).toMatchObject({ severity: 'high', values: { rate: 40, missed: 24 } })
  })

  it('finds the source that wins deals best and a busy source with none', () => {
    const s = advisorSignals({
      ...empty,
      business: business({
        current: totals({ leads: 60, replied: 60, wonLeads: 6 }),
        bySource: [
          { source: 'facebook_lead_form', leads: 30, replied: 30, wonLeads: 1, dealsWon: 1, revenue: 5000 },
          { source: 'whatsapp', leads: 10, replied: 10, wonLeads: 5, dealsWon: 5, revenue: 40000 },
          { source: 'instagram', leads: 20, replied: 8, wonLeads: 0, dealsWon: 0, revenue: 0 },
        ],
      }),
    })
    expect(s.find((x) => x.kind === 'best_source')).toMatchObject({ severity: 'good', values: { source: 'Whatsapp', rate: 50 } })
    expect(s.find((x) => x.kind === 'quiet_source')).toMatchObject({ values: { source: 'Instagram', leads: 20, replied: 40 } })
  })

  it('flags a campaign that costs far more per lead than the rest', () => {
    const campaign = (key: string, spend: number, leads: number) => ({ key, name: key, leads, wonLeads: 0, dealsWon: 0, revenue: 0, spend, clicks: 0, metaLeads: leads })
    const s = advisorSignals({
      ...empty,
      business: business({ byCampaign: [campaign('Elevator', 10000, 100), campaign('Diwali', 8000, 5), campaign('Small', 50, 0)] }),
    })
    const costly = s.find((x) => x.kind === 'costly_campaign')
    expect(costly).toMatchObject({ id: 'costly_campaign:diwali', severity: 'medium', values: { name: 'Diwali', leads: 5 } })
    // A tiny campaign with no leads isn't worth a tip.
    expect(s.filter((x) => x.kind === 'costly_campaign')).toHaveLength(1)
  })

  it('compares templates and flags opt-outs', () => {
    const templates: TemplatePerformanceData = {
      from: '2026-12-01', to: '2026-12-30', timeZone: 'Asia/Kolkata', showCost: false,
      templates: [tpl('welcome', { replied: 80 }), tpl('offer', { replied: 2, optOuts: 12 }), tpl('reminder', { replied: 30 })],
    }
    const s = advisorSignals({ ...empty, templates })
    expect(s.find((x) => x.kind === 'best_template')?.values.name).toBe('welcome')
    expect(s.find((x) => x.kind === 'template_weak')).toMatchObject({ values: { name: 'offer', best: 'welcome' } })
    expect(s.find((x) => x.kind === 'template_opt_outs')).toMatchObject({ severity: 'high', values: { name: 'offer', optOuts: 12, rate: 6 } })
  })

  it('puts what stops the business first', () => {
    const s = advisorSignals({
      ...empty,
      health: health({ balance: 0, used30d: 500, status: 'disconnected', failed: 30, outgoing: 100 }),
      team: team([member({ untouched: 2 })]),
    })
    expect(s[0].kind).toBe('number_problem')
    expect(s.map((x) => x.kind)).toEqual(expect.arrayContaining(['message_wallet_low', 'messages_failing']))
    expect(s.find((x) => x.kind === 'message_wallet_low')?.values.days).toBe(0)
    expect(s.find((x) => x.kind === 'messages_failing')?.values.reason).toBe('Payment issue (131042)')
  })

  it('finds the leakiest and slowest pipeline stages', () => {
    const stage = (id: string, o: Partial<StagesReport['pipelines'][number]['stages'][number]>) => ({
      id, name: id, entered: 0, openNow: 0, openValue: 0, medianDays: null, waitingDays: null, movedOn: 0, movedBack: 0, won: 0, lost: 0, ...o,
    })
    const stages: StagesReport = {
      currency: 'INR', trackedMoves: 10, backfilledDeals: 0,
      pipelines: [{ id: 'p', name: 'Sales', newDeals: 10, won: 2, lost: 5, daysToWin: 12, stages: [stage('Quote', { lost: 4, medianDays: 3 }), stage('Demo', { medianDays: 9, openNow: 3, openValue: 45000 })] }],
    }
    const s = advisorSignals({ ...empty, stages })
    expect(s.find((x) => x.kind === 'stage_leak')).toMatchObject({ values: { stage: 'Quote', lost: 4 } })
    expect(s.find((x) => x.kind === 'stage_slow')).toMatchObject({ values: { stage: 'Demo', days: 9, open: 3 }, href: '/pipelines' })
  })

  it('gives every finding a unique id', () => {
    const s = advisorSignals({
      ...empty,
      team: team([member({ untouched: 3 })]),
      business: business({ current: totals({ leads: 40, replied: 10 }), previous: totals({ leads: 80 }) }),
    })
    expect(new Set(s.map((x) => x.id)).size).toBe(s.length)
  })
})

describe('quickTips', () => {
  it('keeps problems first and at most one good thing when there are many problems', () => {
    const s = advisorSignals({
      ...empty,
      health: health({ balance: 0, used30d: 500, status: 'disconnected', failed: 30, outgoing: 100 }),
      team: team([member({ untouched: 9, followUpsOverdue: 4 })], { unassigned: { openChats: 0, untouched: 3, followUpsOverdue: 0 } }),
      business: business({ current: totals({ leads: 60, replied: 20 }), previous: totals({ leads: 30 }) }),
    })
    const tips = quickTips(s)
    expect(tips.length).toBe(MAX_TIPS)
    expect(tips.map((t) => s.find((x) => x.id === t.signal)?.severity).filter((v) => v === 'good').length).toBeLessThanOrEqual(1)
  })
})

describe('advisorFacts', () => {
  it('keeps numbers and names, rounded, and no customer details', () => {
    const facts = advisorFacts(
      {
        ...empty,
        business: business({ current: totals({ leads: 10, replied: 7, revenue: 1234.56 }), bySource: [{ source: 'facebook_lead_form', leads: 10, replied: 7, wonLeads: 1, dealsWon: 1, revenue: 1234.56 }] }),
        team: team([member({ medianMinutes: 12.345 })]),
      },
      { workspace: 'Acme', from: '2026-12-01', to: '2026-12-07' },
    )
    expect(facts.period).toEqual({ from: '2026-12-01', to: '2026-12-07', comparedWith: { from: '2026-11-24', to: '2026-11-30' } })
    const b = facts.business as { now: { revenue: number }; replyRatePercent: number; sources: { source: string }[] }
    expect(b.now.revenue).toBe(1235)
    expect(b.replyRatePercent).toBe(70)
    expect(b.sources[0].source).toBe('Facebook lead form')
    const t = facts.team as { members: { typicalReplyMinutes: number }[] }
    expect(t.members[0].typicalReplyMinutes).toBe(12.3)
    expect(JSON.stringify(facts)).not.toMatch(/phone|avatar|userId/i)
  })
})

describe('prompts', () => {
  it('asks for JSON in the person\'s language with the findings attached', () => {
    const signals = advisorSignals({ ...empty, team: team([member({ untouched: 3 })]) })
    const p = advisorPrompt({ facts: { a: 1 }, signals, locale: 'hi', brand: 'Metawox' })
    expect(p.systemPrompt).toContain('Write in Hindi')
    expect(p.systemPrompt).toContain('Reply with JSON only')
    expect(p.messages[0].content).toContain('"untouched_leads"')
  })

  it('answers questions in the asker\'s language, from the numbers only, with a short history', () => {
    const history = Array.from({ length: 10 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: `m${i}` }))
    const p = askPrompt({ facts: { leads: 5 }, question: 'Kitne leads aaye?', history, brand: 'Metawox' })
    expect(p.systemPrompt).toContain('Hinglish gets Hinglish')
    expect(p.systemPrompt).toContain('"leads":5')
    expect(p.messages).toHaveLength(7)
    expect(p.messages.at(-1)).toEqual({ role: 'user', content: 'Kitne leads aaye?' })
  })
})

describe('parseAdvice', () => {
  const signals = advisorSignals({ ...empty, team: team([member({ untouched: 3, followUpsOverdue: 1 })]) })

  it('reads JSON inside extra text and drops unknown or repeated findings', () => {
    const text = 'Sure!\n```json\n' + JSON.stringify({
      summary: ' A quiet   week. ',
      tips: [
        { signal: 'untouched_leads', title: 'Reply to waiting leads', advice: 'Three leads wait.' },
        { signal: 'made_up', title: 'x', advice: 'y' },
        { signal: 'untouched_leads', title: 'again', advice: 'again' },
        { signal: 'overdue_follow_ups', advice: 'Call them today.' },
      ],
    }) + '\n```'
    const parsed = parseAdvice(text, signals)
    expect(parsed?.summary).toBe('A quiet week.')
    expect(parsed?.tips).toEqual([
      { signal: 'untouched_leads', title: 'Reply to waiting leads', advice: 'Three leads wait.' },
      { signal: 'overdue_follow_ups', title: undefined, advice: 'Call them today.' },
    ])
  })

  it('returns null for text that is not advice', () => {
    expect(parseAdvice('I cannot help with that', signals)).toBeNull()
    expect(parseAdvice('{"nope": true}', signals)).toBeNull()
    expect(parseAdvice('{broken', signals)).toBeNull()
  })
})

describe('parseAdvisorReport', () => {
  it('keeps only known findings, safe links and tips that point at a finding', () => {
    const r = parseAdvisorReport({
      id: 'r1', created_at: '2027-01-02T10:00:00Z', created_by: null, period_from: '2026-12-26', period_to: '2027-01-01', ai: true, ai_skipped: null, summary: 'Good week',
      signals: [
        { id: 'untouched_leads', kind: 'untouched_leads', severity: 'high', values: { count: 3 }, href: 'https://evil.example', weight: 1 },
        { id: 'x', kind: 'not_a_kind', severity: 'high', values: {}, href: '/', weight: 1 },
      ],
      tips: [{ signal: 'untouched_leads', advice: 'Reply' }, { signal: 'x' }],
    })
    expect(r?.signals).toHaveLength(1)
    expect(r?.signals[0].href).toBe('/reports')
    expect(r?.tips).toEqual([{ signal: 'untouched_leads', advice: 'Reply' }])
    expect(r?.aiSkipped).toBeNull()
  })
})

describe('parseAdvisorReport round trip', () => {
  it('reads advice the API already read, as the page gets it', () => {
    const first = parseAdvisorReport({
      id: 'r1', created_at: '2027-01-02T10:00:00Z', created_by: 'u1', period_from: '2026-12-04', period_to: '2027-01-02', ai: false, ai_skipped: 'no_balance',
      summary: null, signals: [], tips: [],
    })
    expect(parseAdvisorReport(JSON.parse(JSON.stringify(first)))).toEqual(first)
    expect(first).toMatchObject({ createdAt: '2027-01-02T10:00:00Z', createdBy: 'u1', from: '2026-12-04', to: '2027-01-02', aiSkipped: 'no_balance' })
  })
})

describe('sourceName', () => {
  it('turns source keys into words', () => {
    expect(sourceName('facebook_lead_form')).toBe('Facebook lead form')
    expect(sourceName('')).toBe('Unknown')
  })
})
