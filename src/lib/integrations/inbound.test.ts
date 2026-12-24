import { describe, expect, it } from 'vitest'

import {
  asMapping,
  flattenPayload,
  getPath,
  guessMapping,
  normalizePhone,
  parseBody,
  resolveRequest,
  templateVarCount,
} from './inbound'

const sample = {
  event: 'lead',
  data: { customer: { full_name: 'Asha Rao', mobile: '98765 43210', email: 'asha@example.com' }, budget: 4500000, tags: ['hot', 'pune'] },
}

describe('payload paths', () => {
  it('flattens nested objects and arrays', () => {
    expect(flattenPayload(sample)).toEqual([
      { path: 'event', value: 'lead' },
      { path: 'data.customer.full_name', value: 'Asha Rao' },
      { path: 'data.customer.mobile', value: '98765 43210' },
      { path: 'data.customer.email', value: 'asha@example.com' },
      { path: 'data.budget', value: '4500000' },
      { path: 'data.tags.0', value: 'hot' },
      { path: 'data.tags.1', value: 'pune' },
    ])
  })

  it('reads values by path', () => {
    expect(getPath(sample, 'data.customer.full_name')).toBe('Asha Rao')
    expect(getPath(sample, 'data.tags.1')).toBe('pune')
    expect(getPath(sample, 'data.customer')).toBe('')
    expect(getPath(sample, 'nope.x')).toBe('')
    expect(getPath(sample, undefined)).toBe('')
  })
})

describe('normalizePhone', () => {
  it('handles the ways people write Indian and international numbers', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210')
    expect(normalizePhone('098765-43210')).toBe('+919876543210')
    expect(normalizePhone('919876543210')).toBe('+919876543210')
    expect(normalizePhone('+91 98765 43210')).toBe('+919876543210')
    expect(normalizePhone('0091 98765 43210')).toBe('+919876543210')
    expect(normalizePhone('+1 (415) 555-0123')).toBe('+14155550123')
    expect(normalizePhone('4155550123', '1')).toBe('+14155550123')
    expect(normalizePhone('12345')).toBeNull()
    expect(normalizePhone('')).toBeNull()
  })
})

describe('resolveRequest', () => {
  const mapping = asMapping({
    phone: 'data.customer.mobile',
    name: 'data.customer.full_name',
    email: 'data.customer.email',
    fields: [{ path: 'data.budget', field_id: 'f-budget' }, { path: 'data.missing', field_id: 'f-x' }],
    tag_names: ['Website'],
    template: { id: 't', name: 'welcome', language: 'en', params: [{ kind: 'name' }, { kind: 'path', path: 'data.tags.1' }, { kind: 'text', text: '' }] },
  })

  it('maps a request onto a contact and template variables', () => {
    expect(resolveRequest(sample, mapping)).toEqual({
      phone: '+919876543210',
      name: 'Asha Rao',
      email: 'asha@example.com',
      fields: [{ field_id: 'f-budget', value: '4500000' }],
      params: ['Asha', 'pune', '-'],
      problem: null,
    })
  })

  it('explains what is missing', () => {
    expect(resolveRequest({}, mapping).problem).toBe('No phone number in "data.customer.mobile".')
    expect(resolveRequest({ data: { customer: { mobile: 'abc' } } }, mapping).problem).toBe('"abc" isn\'t a phone number.')
    expect(resolveRequest(sample, asMapping({})).problem).toBe('Choose which field holds the phone number.')
  })

  it('cleans stored mappings', () => {
    expect(asMapping({ country_code: 'x', fields: [{ path: 1 }], tag_names: ['', 'A'] })).toEqual({
      phone: undefined,
      name: undefined,
      email: undefined,
      country_code: '91',
      fields: [],
      tag_names: ['A'],
      template: null,
    })
  })
})

describe('helpers', () => {
  it('counts template variables', () => {
    expect(templateVarCount('Hi {{1}}, your visit on {{2}} is confirmed. {{1}}')).toBe(2)
    expect(templateVarCount('No variables')).toBe(0)
    expect(templateVarCount(null)).toBe(0)
  })

  it('reads JSON, web forms and plain text', () => {
    expect(parseBody('{"a":1}', 'application/json')).toEqual({ a: 1 })
    expect(parseBody('name=Asha+Rao&phone=9876543210', 'application/x-www-form-urlencoded')).toEqual({ name: 'Asha Rao', phone: '9876543210' })
    expect(parseBody('{bad', 'application/json')).toEqual({ raw: '{bad' })
    expect(parseBody('', null)).toEqual({})
  })

  it('guesses phone, name and email', () => {
    expect(guessMapping(sample)).toEqual({ phone: 'data.customer.mobile', name: 'data.customer.full_name', email: 'data.customer.email' })
  })
})

describe('sheetsScript', async () => {
  const { sheetsScript } = await import('./sheets-script')
  it('embeds the URL and sheet name safely and is valid JavaScript', () => {
    const s = sheetsScript('https://metawox.com/api/hooks/abc', 'Leads "2026"')
    expect(s).toContain('const METAWOX_URL = "https://metawox.com/api/hooks/abc";')
    expect(s).toContain('const SHEET_NAME = "Leads \\"2026\\"";')
    expect(() => new Function(s)).not.toThrow()
  })
})
