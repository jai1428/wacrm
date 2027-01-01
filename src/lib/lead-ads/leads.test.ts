import { describe, expect, it } from 'vitest'

import {
  answersText,
  asFormSettings,
  extractLead,
  humanizeKey,
  leadPlatform,
  leadRecord,
  leadSource,
  parseLeadgenWebhook,
  pollSince,
} from './leads'

describe('parseLeadgenWebhook', () => {
  it('reads leadgen changes and ignores everything else', () => {
    const body = {
      object: 'page',
      entry: [
        {
          id: '111111',
          time: 1,
          changes: [
            { field: 'leadgen', value: { leadgen_id: '9990001', page_id: '111111', form_id: '5550001', ad_id: '7770001', created_time: 1767200000 } },
            { field: 'feed', value: { item: 'comment' } },
            { field: 'leadgen', value: { leadgen_id: '9990001', page_id: '111111', form_id: '5550001' } },
            { field: 'leadgen', value: { leadgen_id: 'bad', page_id: '111111', form_id: '5550001' } },
          ],
        },
        { id: '222222', changes: [{ field: 'leadgen', value: { leadgen_id: '9990002', form_id: '5550002' } }] },
      ],
    }
    expect(parseLeadgenWebhook(body)).toEqual([
      { pageId: '111111', leadgenId: '9990001', formId: '5550001', adId: '7770001', createdTime: 1767200000 },
      { pageId: '222222', leadgenId: '9990002', formId: '5550002', adId: null, createdTime: null },
    ])
    expect(parseLeadgenWebhook({ object: 'instagram', entry: [] })).toEqual([])
    expect(parseLeadgenWebhook(null)).toEqual([])
  })
})

describe('extractLead', () => {
  const questions = [{ key: 'what_is_your_budget?', label: 'Your budget' }]

  it('finds name, phone, email and city and keeps every answer', () => {
    const lead = extractLead(
      [
        { name: 'full_name', values: ['Asha Rao'] },
        { name: 'phone_number', values: ['+91 98765 43210'] },
        { name: 'email', values: ['Asha@Example.com'] },
        { name: 'city', values: ['Pune'] },
        { name: 'what_is_your_budget?', values: ['50k_-_1_lakh'] },
      ],
      questions,
    )
    expect(lead).toMatchObject({ name: 'Asha Rao', phone: '+919876543210', email: 'asha@example.com', city: 'Pune' })
    expect(lead.answers.find((a) => a.key === 'what_is_your_budget?')).toEqual({ key: 'what_is_your_budget?', label: 'Your budget', value: '50k - 1 lakh' })
  })

  it('joins first and last name and adds the country code to 10-digit numbers', () => {
    const lead = extractLead([
      { name: 'first_name', values: ['Ravi'] },
      { name: 'last_name', values: ['Kumar'] },
      { name: 'phone_number', values: ['9876543210'] },
      { name: 'email', values: ['not an email'] },
    ])
    expect(lead).toMatchObject({ name: 'Ravi Kumar', phone: '+919876543210', email: '' })
  })

  it('reports a missing or unreadable phone', () => {
    expect(extractLead([{ name: 'full_name', values: ['X'] }]).phone).toBeNull()
    const bad = extractLead([{ name: 'phone_number', values: ['12'] }])
    expect(bad).toMatchObject({ phone: null, rawPhone: '12' })
  })
})

describe('helpers', () => {
  it('writes the other answers as a note, without name, phone or email', () => {
    const lead = extractLead(
      [
        { name: 'full_name', values: ['Asha'] },
        { name: 'phone_number', values: ['9876543210'] },
        { name: 'what_type_of_business?', values: ['restaurant'] },
      ],
      [],
    )
    expect(answersText(lead.answers)).toBe('What type of business?: restaurant')
    expect(humanizeKey('when_are_you_looking')).toBe('When are you looking')
  })

  it('tells Instagram and Facebook leads apart', () => {
    expect(leadPlatform('ig')).toBe('instagram')
    expect(leadPlatform('fb')).toBe('facebook')
    expect(leadPlatform(undefined)).toBe('facebook')
    expect(leadSource('ig')).toBe('instagram_lead_form')
    expect(leadSource('fb')).toBe('facebook_lead_form')
  })

  it('keeps only valid form settings', () => {
    const s = asFormSettings({
      enabled: false,
      tag_names: ['Meta', '', 3],
      field_map: { budget: '3f9d7c2a-1b2c-4d5e-8f90-123456789abc', bad: 'nope' },
      template: { id: 't', name: 'welcome', language: 'en', params: [{ kind: 'name' }] },
    })
    expect(s).toEqual({
      enabled: false,
      tagNames: ['Meta'],
      fieldMap: { budget: '3f9d7c2a-1b2c-4d5e-8f90-123456789abc' },
      template: { id: 't', name: 'welcome', language: 'en', params: [{ kind: 'name' }] },
    })
    expect(asFormSettings({}).enabled).toBe(true)
    expect(asFormSettings({ template: { id: 'x' } }).template).toBeNull()
  })

  it('builds a flat record for template variables and webhooks', () => {
    const contact = extractLead([
      { name: 'full_name', values: ['Asha'] },
      { name: 'phone_number', values: ['9876543210'] },
      { name: 'budget', values: ['10k'] },
    ])
    const rec = leadRecord({ id: '1', campaign_name: 'Diwali', ad_name: 'Ad 1', platform: 'ig' }, contact, 'Enquiry form')
    expect(rec).toMatchObject({ name: 'Asha', phone: '+919876543210', form_name: 'Enquiry form', campaign_name: 'Diwali', ad_name: 'Ad 1', platform: 'instagram', budget: '10k' })
  })

  it('looks back an hour before the last check, never more than two days', () => {
    const now = new Date('2027-01-01T12:00:00Z')
    expect(pollSince('2027-01-01T11:45:00Z', now)).toBe(Math.floor(new Date('2027-01-01T10:45:00Z').getTime() / 1000))
    expect(pollSince(null, now)).toBe(Math.floor(new Date('2026-12-30T12:00:00Z').getTime() / 1000))
    expect(pollSince('2026-01-01T00:00:00Z', now)).toBe(Math.floor(new Date('2026-12-30T12:00:00Z').getTime() / 1000))
  })
})
