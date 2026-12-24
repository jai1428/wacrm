import { afterEach, describe, expect, it, vi } from 'vitest'

import { chatNote, dashedPhone, hubspotClient, htmlLines, leadsquaredClient, splitName, zohoAccountsHost } from './providers'

afterEach(() => vi.unstubAllGlobals())

function stubFetch(handler: (url: string, init?: RequestInit) => { status?: number; body: unknown }) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const r = handler(url, init)
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  })
  return calls
}

describe('crm helpers', () => {
  it('splits names and uses the phone when there is none', () => {
    expect(splitName('Asha Rao', '+919876543210')).toEqual({ first: 'Asha', last: 'Rao' })
    expect(splitName('Asha Devi Rao', '+91')).toEqual({ first: 'Asha Devi', last: 'Rao' })
    expect(splitName('', '+919876543210')).toEqual({ first: '', last: '+919876543210' })
    expect(splitName('919876543210', '+919876543210')).toEqual({ first: '', last: '+919876543210' })
  })

  it('formats phones for LeadSquared', () => {
    expect(dashedPhone('+919876543210')).toBe('+91-9876543210')
    expect(dashedPhone('+14155550100')).toBe('+14155550100')
  })

  it('knows Zoho account hosts', () => {
    expect(zohoAccountsHost('in')).toBe('https://accounts.zoho.in')
    expect(zohoAccountsHost('ca')).toBe('https://accounts.zohocloud.ca')
  })

  it('writes a chat note in IST, oldest first', () => {
    const note = chatNote([
      { at: '2026-12-24T04:30:00Z', from: 'customer', type: 'text', text: 'Hi,\nprice?', template: null },
      { at: '2026-12-24T04:31:00Z', from: 'agent', type: 'template', text: null, template: 'price_list' },
      { at: '2026-12-24T04:32:00Z', from: 'customer', type: 'image', text: null, template: null },
    ])
    const lines = note.split('\n')
    expect(lines[0]).toBe('WhatsApp chat from Metawox (3 messages)')
    expect(lines[2]).toMatch(/24 Dec.*10:00 Customer: Hi, price\?$/)
    expect(lines[3]).toMatch(/Team: \[Template: price_list\]$/)
    expect(lines[4]).toMatch(/Customer: \[image\]$/)
    expect(htmlLines('a<b>\nc')).toBe('a&lt;b&gt;<br>c')
  })
})

describe('hubspot client', () => {
  it('updates an existing contact found by phone', async () => {
    const calls = stubFetch((url) => (url.includes('/search') ? { body: { results: [{ id: '51' }] } } : { body: { id: '51' } }))
    const id = await hubspotClient('k').upsert({ phone: '+919876543210', name: 'Asha Rao', email: '' })
    expect(id).toBe('51')
    expect(calls[1].url).toContain('/crm/v3/objects/contacts/51')
    expect(calls[1].init?.method).toBe('PATCH')
    expect(JSON.parse(String(calls[1].init?.body)).properties).toEqual({ phone: '+919876543210', firstname: 'Asha', lastname: 'Rao' })
  })

  it('creates a contact when none matches and keeps the phone as last name', async () => {
    const calls = stubFetch((url) => (url.includes('/search') ? { body: { results: [] } } : { body: { id: '77' } }))
    expect(await hubspotClient('k').upsert({ phone: '+919876543210', name: '', email: 'a@b.co' })).toBe('77')
    expect(JSON.parse(String(calls[1].init?.body)).properties).toEqual({ phone: '+919876543210', lastname: '+919876543210', email: 'a@b.co' })
  })

  it('reports rejected keys', async () => {
    stubFetch(() => ({ status: 401, body: { message: 'bad' } }))
    expect(await hubspotClient('k').check()).toMatch(/did not accept/)
  })
})

describe('leadsquared client', () => {
  it('creates or updates by phone and returns the lead id', async () => {
    const calls = stubFetch(() => ({ body: { Status: 'Success', Message: { Id: 'lead-1' } } }))
    const id = await leadsquaredClient('api-in21.leadsquared.com', 'A', 'S').upsert({ phone: '+919876543210', name: 'Ravi K', email: '' })
    expect(id).toBe('lead-1')
    expect(calls[0].url).toContain('https://api-in21.leadsquared.com/v2/LeadManagement.svc/Lead.CreateOrUpdate?accessKey=A&secretKey=S')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual([
      { Attribute: 'Phone', Value: '+91-9876543210' },
      { Attribute: 'FirstName', Value: 'Ravi' },
      { Attribute: 'LastName', Value: 'K' },
      { Attribute: 'SearchBy', Value: 'Phone' },
    ])
  })
})
