import { describe, expect, it } from 'vitest'

import { buildDigest, digestAttention, digestComparison, digestPeriod, digestTemplateValues, formatMoney, maskPhone } from './digest'
import { parseBusinessReport, parseHealth, parseTeamReport } from './report'

const business = parseBusinessReport({
  from: '2026-12-31',
  to: '2026-12-31',
  currency: 'INR',
  adCurrency: 'INR',
  walletCurrency: 'INR',
  current: { leads: 12, replied: 6, dealsWon: 2, revenue: 50000, adSpend: 1200, adLeads: 10 },
  previous: { leads: 10, replied: 5, dealsWon: 2, revenue: 0, adSpend: 1500, adLeads: 10 },
  openPipeline: { deals: 3, value: 90000 },
})

const team = parseTeamReport({
  currency: 'INR',
  replyTargetMinutes: 5,
  manager: true,
  members: [
    { userId: 'a', name: 'Asha', replies: 40, answered: 10, medianMinutes: 3, untouched: 1, followUpsOverdue: 2, dealsWon: 2, wonValue: 50000 },
    { userId: 'b', name: 'Ravi', replies: 12, answered: 5, medianMinutes: 42, untouched: 3, followUpsOverdue: 0 },
  ],
  unassigned: { openChats: 1, untouched: 4, followUpsOverdue: 1 },
})

describe('digest periods', () => {
  // 09:00 in India on 1 Jan 2027
  const at = new Date('2027-01-01T03:30:00Z')

  it('covers yesterday, the last 7 days or last month', () => {
    expect(digestPeriod('daily', at, 'Asia/Kolkata')).toEqual({ from: '2026-12-31', to: '2026-12-31', label: 'Thu 31 Dec 2026' })
    expect(digestPeriod('weekly', at, 'Asia/Kolkata')).toEqual({ from: '2026-12-25', to: '2026-12-31', label: '25 – 31 Dec 2026' })
    expect(digestPeriod('monthly', at, 'Asia/Kolkata')).toEqual({ from: '2026-12-01', to: '2026-12-31', label: 'December 2026' })
  })

  it('uses the digest time zone', () => {
    // 12:00 UTC on 1 Jan: 07:00 in New York (yesterday), 17:30 in India (today so far).
    const noonUtc = new Date('2027-01-01T12:00:00Z')
    expect(digestPeriod('daily', noonUtc, 'America/New_York')).toEqual({ from: '2026-12-31', to: '2026-12-31', label: 'Thu 31 Dec 2026' })
    expect(digestPeriod('daily', noonUtc, 'Asia/Kolkata').from).toBe('2027-01-01')
  })

  it('covers today so far when a daily digest goes out in the evening', () => {
    // 19:00 in India on 1 Jan 2027
    const evening = new Date('2027-01-01T13:30:00Z')
    expect(digestPeriod('daily', evening, 'Asia/Kolkata')).toEqual({
      from: '2027-01-01',
      to: '2027-01-01',
      label: 'Fri 1 Jan 2027, until 19:00',
      partial: true,
    })
    // 11:00 is still a morning digest.
    expect(digestPeriod('daily', new Date('2027-01-01T05:30:00Z'), 'Asia/Kolkata').partial).toBeUndefined()
    // Weekly and monthly digests are not affected.
    expect(digestPeriod('weekly', evening, 'Asia/Kolkata').partial).toBeUndefined()
  })

  it('labels weeks across months and years', () => {
    expect(digestPeriod('weekly', new Date('2027-01-04T06:00:00Z'), 'Asia/Kolkata').label).toBe('28 Dec 2026 – 3 Jan 2027')
    expect(digestPeriod('weekly', new Date('2027-03-03T06:00:00Z'), 'Asia/Kolkata').label).toBe('24 Feb – 2 Mar 2027')
  })

  it('compares a month with the whole month before', () => {
    expect(digestComparison({ from: '2027-03-01', to: '2027-03-31' }, 'monthly')).toEqual({ from: '2027-02-01', to: '2027-02-28' })
    expect(digestComparison({ from: '2027-01-01', to: '2027-01-31' }, 'monthly')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(digestComparison({ from: '2026-12-25', to: '2026-12-31' }, 'weekly')).toEqual({ from: '2026-12-18', to: '2026-12-24' })
  })
})

describe('digest content', () => {
  it('shows no change figures for today so far', () => {
    const d = buildDigest({ name: 'Evening report', workspace: 'Acme', period: { from: '2027-01-01', to: '2027-01-01', label: 'Fri 1 Jan 2027, until 19:00', partial: true }, admin: true, business, team })
    expect(d.title).toBe('Evening report: Fri 1 Jan 2027, until 19:00')
    expect(d.sections[0].lines.every((l) => l.change === '')).toBe(true)
    expect(d.sections[0].lines[0]).toMatchObject({ label: 'New leads', value: '12' })
  })

  it('gives owners the business, team and warnings', () => {
    const health = parseHealth({
      wallets: { message: { balance: 0, used30d: 300 }, ai: { topupCredits: 100, planCredits: 0, used30d: 900 } },
      number: { status: 'connected', quality: 'GREEN' },
      messages: { outgoing: 15, failed: 4, topErrors: [{ code: 131042, title: 'Payment issue', count: 4 }] },
    })
    const d = buildDigest({ name: 'Daily report', workspace: 'Acme', period: { from: '2026-12-31', to: '2026-12-31', label: 'Thu 31 Dec 2026' }, admin: true, business, team, health, url: 'https://metawox.com/reports' })
    expect(d.title).toBe('Daily report: Thu 31 Dec 2026')
    expect(d.sections.map((s) => s.title)).toEqual(['Business', 'Team'])
    const biz = d.sections[0].lines
    expect(biz[0]).toMatchObject({ label: 'New leads', value: '12', change: '+20%' })
    expect(biz.find((l) => l.label === 'Revenue won')).toMatchObject({ change: 'new' })
    // Spending less is good news.
    expect(biz.find((l) => l.label === 'Ad spend')).toMatchObject({ change: '-20%', worse: false })
    const tm = d.sections[1].lines
    expect(tm.find((l) => l.label === 'Leads with no reply yet')?.value).toBe('8')
    expect(tm.find((l) => l.label === 'Top teammate')?.value).toContain('Asha')
    expect(tm.find((l) => l.label === 'Slowest replies')?.value).toContain('Ravi')
    expect(d.attention[0]).toContain('message wallet is empty')
    expect(d.attention.join(' ')).toContain('Payment issue, 131042')
    expect(d.attention.join(' ')).toContain('4 leads have no one assigned')
    expect(d.summary).not.toMatch(/[\n\t]/)
    expect(d.summary).toContain('New leads 12 (+20%)')
    expect(d.text).toContain('Open reports: https://metawox.com/reports')
    expect(d.html).toContain('Needs attention')
  })

  it('gives agents only their own numbers', () => {
    const mine = parseTeamReport({ currency: 'INR', manager: false, members: [{ userId: 'b', name: 'Ravi', newChats: 4, replies: 12, untouched: 3, followUpsOverdue: 2 }] })
    const d = buildDigest({ name: 'My day', workspace: 'Acme', period: { from: '2026-12-31', to: '2026-12-31', label: 'x' }, admin: false, team: mine })
    expect(d.sections.map((s) => s.title)).toEqual(['Your numbers'])
    expect(d.attention).toEqual(['You have 2 overdue follow-ups.', '3 of your leads have no reply yet.'])
    expect(d.text).not.toContain('Business')
  })

  it('escapes names in the email', () => {
    const d = buildDigest({ name: '<b>x</b>', workspace: 'A & B', period: { from: 'a', to: 'b', label: 'x' }, admin: true })
    expect(d.html).not.toContain('<b>x</b>')
    expect(d.html).toContain('A &amp; B')
    expect(d.summary).toBe('No activity in this period')
  })
})

describe('digest helpers', () => {
  it('fills 1 or 2 template variables', () => {
    const c = { title: 'Daily: Thu', summary: 'New leads 3' }
    expect(digestTemplateValues(1, c)).toEqual(['Daily: Thu. New leads 3'])
    expect(digestTemplateValues(2, c)).toEqual(['Daily: Thu', 'New leads 3'])
    expect(digestTemplateValues(0, c)).toBeNull()
    expect(digestTemplateValues(3, c)).toBeNull()
  })

  it('formats money and masks numbers', () => {
    expect(formatMoney(123456, 'INR')).toBe('₹1,23,456')
    expect(formatMoney(56.5, 'INR')).toBe('₹56.50')
    expect(formatMoney(1200, 'USD')).toBe('$1,200')
    expect(maskPhone('+919876543210')).toBe('+91•••••43210')
  })

  it('has no warnings when all is well', () => {
    expect(digestAttention(parseHealth({ wallets: { message: { balance: 500, used30d: 30 } }, number: { status: 'connected' } }))).toEqual([])
  })
})

describe('digestTemplateVariables', () => {
  it('accepts approved templates with 1 or 2 plain variables', async () => {
    const { digestTemplateVariables } = await import('./digest')
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: 'Your report: {{1}}' })).toBe(1)
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: '{{1}} – {{2}}', header_type: 'text', header_content: 'Report' })).toBe(2)
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: '{{1}}', buttons: [{ type: 'URL', url: 'https://metawox.com/reports' }] })).toBe(1)
  })

  it('rejects templates a digest cannot fill', async () => {
    const { digestTemplateVariables } = await import('./digest')
    expect(digestTemplateVariables({ status: 'PENDING', body_text: '{{1}}' })).toBeNull()
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: 'No variables' })).toBeNull()
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: '{{1}} {{2}} {{3}}' })).toBeNull()
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: '{{name}}' })).toBeNull()
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: '{{1}}', header_type: 'image' })).toBeNull()
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: '{{1}}', header_type: 'text', header_content: 'Hi {{1}}' })).toBeNull()
    expect(digestTemplateVariables({ status: 'APPROVED', body_text: '{{1}}', buttons: [{ type: 'URL', url: 'https://x.com/{{1}}' }] })).toBeNull()
  })
})

describe('parsePhoneList', () => {
  it('reads numbers one per line or with commas', async () => {
    const { parsePhoneList } = await import('./digest')
    expect(parsePhoneList('+91 98765 43210\n919876543211, 12ab\n\n+91 98765-43210')).toEqual({
      numbers: ['+919876543210', '+919876543211'],
      invalid: ['12ab'],
    })
  })
})
