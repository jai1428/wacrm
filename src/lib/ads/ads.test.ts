import { describe, expect, it } from 'vitest'

import { adClickRow } from './clicks'
import { capiEvent, graphErrorText, skipReason, type QueuedEvent } from './conversions'
import { adName, adTotals, conversionRate, formatRupees, type AdReportRow } from './report'

describe('adClickRow', () => {
  const base = { accountId: 'a', contactId: 'c', conversationId: 'v', metaTimestamp: '1766500000', isNewContact: true }

  it('keeps the ad fields and the click id', () => {
    const row = adClickRow({
      ...base,
      referral: {
        source_type: 'AD',
        source_id: '120200000001',
        headline: '2BHK in Pune',
        image_url: 'https://scontent.example/x.jpg',
        ctwa_clid: 'ARAkLk-abc',
        source_url: 'javascript:alert(1)',
      },
    })
    expect(row).toMatchObject({
      account_id: 'a',
      contact_id: 'c',
      conversation_id: 'v',
      source_type: 'ad',
      source_id: '120200000001',
      headline: '2BHK in Pune',
      thumbnail_url: 'https://scontent.example/x.jpg',
      ctwa_clid: 'ARAkLk-abc',
      source_url: null,
      is_new_contact: true,
      clicked_at: new Date(1766500000 * 1000).toISOString(),
    })
  })

  it('ignores an empty or invalid referral', () => {
    expect(adClickRow({ ...base, referral: null })).toBeNull()
    expect(adClickRow({ ...base, referral: {} })).toBeNull()
    expect(adClickRow({ ...base, referral: 'ad' })).toBeNull()
  })
})

describe('conversions', () => {
  const ev: QueuedEvent = {
    id: 'e1',
    event_name: 'Purchase',
    value: '4999.00',
    currency: 'INR',
    event_time: '2026-12-20T10:00:00.000Z',
    attempts: 0,
    ctwa_clid: 'clid-1',
  }

  it('builds a WhatsApp business-messaging event', () => {
    expect(capiEvent(ev, '1234567890')).toEqual({
      event_name: 'Purchase',
      event_time: Math.floor(Date.parse('2026-12-20T10:00:00.000Z') / 1000),
      event_id: 'e1',
      action_source: 'business_messaging',
      messaging_channel: 'whatsapp',
      user_data: { whatsapp_business_account_id: '1234567890', ctwa_clid: 'clid-1' },
      custom_data: { currency: 'INR', value: 4999 },
    })
    const lead = capiEvent({ ...ev, event_name: 'QualifiedLead', value: null, currency: null }, '1')
    expect(lead.custom_data).toBeUndefined()
  })

  it('skips events Meta would reject', () => {
    const now = Date.parse('2026-12-24T10:00:00.000Z')
    expect(skipReason(ev, now)).toBeNull()
    expect(skipReason({ ...ev, ctwa_clid: null }, now)).toMatch(/click id/)
    expect(skipReason({ ...ev, event_time: '2026-12-10T10:00:00.000Z' }, now)).toMatch(/7 days/)
  })

  it('explains Graph errors, with a hint for missing permission', () => {
    expect(graphErrorText({ error: { message: 'Invalid dataset', code: 100 } }, 400)).toBe('Invalid dataset')
    expect(graphErrorText({ error: { message: '(#200) Permissions error', code: 200 } }, 403)).toContain(
      'whatsapp_business_manage_events',
    )
    expect(graphErrorText(null, 500)).toBe('Meta returned 500')
  })
})

describe('report', () => {
  const row = (over: Partial<AdReportRow>): AdReportRow => ({
    ad_key: 'k',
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
    first_click: '',
    last_click: '',
    ...over,
  })

  it('totals rows and names ads', () => {
    const t = adTotals([
      row({ clicks: 5, leads: 4, new_contacts: 3, converted: 1, won_value: '1500.50' }),
      row({ clicks: 2, leads: 2, new_contacts: 2, converted: 1, won_value: 500 }),
    ])
    expect(t).toEqual({ clicks: 7, leads: 6, newContacts: 5, converted: 2, wonValue: 2000.5 })
    expect(adName({ headline: '  Diwali offer ', source_id: '1' })).toBe('Diwali offer')
    expect(adName({ headline: null, source_id: '42' })).toBe('Ad 42')
    expect(adName({ headline: '', source_id: null })).toBe('Unnamed ad')
    expect(conversionRate(1, 4)).toBe('25%')
    expect(conversionRate(0, 0)).toBe('—')
    expect(formatRupees(125000)).toBe('₹1,25,000')
  })
})
