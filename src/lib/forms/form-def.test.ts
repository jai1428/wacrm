import { describe, expect, it } from 'vitest'

import { checkFieldValue } from '@/lib/custom-fields/field-types'

import {
  answerForField,
  buildFlowJson,
  nextFieldKey,
  parseFormResponse,
  starterForm,
  validateForm,
  type FormDef,
} from './form-def'

const form: FormDef = {
  title: 'Book a site visit',
  intro: 'Pick a day and we will confirm.',
  submit_label: 'Book visit',
  fields: [
    { key: 'q1', type: 'text', label: 'Your name', required: true, target: 'name' },
    { key: 'q2', type: 'choice', label: 'Flat size', required: true, options: ['1BHK', '2BHK', '3BHK'], target: 'custom:f-size' },
    { key: 'q3', type: 'checkboxes', label: 'Preferred areas', required: false, options: ['Baner', 'Wakad'], target: 'custom:f-areas' },
    { key: 'q4', type: 'date', label: 'Visit date', required: true, helper: 'Any day this month' },
    { key: 'q5', type: 'opt_in', label: 'Send me offers on WhatsApp', required: false, target: 'custom:f-offers' },
  ],
}

describe('validateForm', () => {
  it('accepts a good form and the starter', () => {
    expect(validateForm(form)).toEqual([])
    expect(validateForm(starterForm())).toEqual([])
  })

  it('explains what Meta would reject', () => {
    const bad: FormDef = {
      title: '',
      intro: '',
      submit_label: 'x'.repeat(31),
      fields: [
        { key: 'q1', type: 'text', label: 'A label that is far too long', required: true },
        { key: 'q1', type: 'dropdown', label: 'Size', required: true, options: ['A', 'a'] },
        { key: 'q3', type: 'choice', label: '', required: false, options: [] },
      ],
    }
    const errors = validateForm(bad)
    expect(errors).toContain('Add a title.')
    expect(errors).toContain('Keep the submit button to 30 characters.')
    expect(errors).toContain('A label that is far too long: WhatsApp allows 20 characters for this label.')
    expect(errors).toContain('Size: internal name is invalid.')
    expect(errors).toContain('Size: options must be different.')
    expect(errors).toContain('Question 3: add a label.')
    expect(errors).toContain('Question 3: add at least one option.')
    expect(validateForm({ ...form, fields: [] })).toContain('Add at least one question.')
  })

  it('picks unused keys', () => {
    expect(nextFieldKey([{ key: 'q1' }, { key: 'q3' }])).toBe('q4')
    expect(nextFieldKey([{ key: 'q2' }])).toBe('q3')
    expect(nextFieldKey([])).toBe('q1')
  })
})

describe('buildFlowJson', () => {
  it('makes a one-screen Flow that returns every answer', () => {
    const json = buildFlowJson(form)
    expect(json.version).toBe('7.3')
    const screen = json.screens[0]
    expect(screen).toMatchObject({ id: 'FORM', title: 'Book a site visit', terminal: true, success: true })
    const children = screen.layout.children as Record<string, unknown>[]
    expect(children[0]).toEqual({ type: 'TextBody', text: 'Pick a day and we will confirm.' })
    expect(children[1]).toEqual({ type: 'TextInput', 'input-type': 'text', name: 'q1', label: 'Your name', required: true })
    expect(children[2]).toEqual({
      type: 'RadioButtonsGroup',
      name: 'q2',
      label: 'Flat size',
      required: true,
      'data-source': [
        { id: 'o0', title: '1BHK' },
        { id: 'o1', title: '2BHK' },
        { id: 'o2', title: '3BHK' },
      ],
    })
    expect(children[4]).toMatchObject({ type: 'DatePicker', 'helper-text': 'Any day this month' })
    expect(children[5]).toMatchObject({ type: 'OptIn', name: 'q5' })
    expect(children[6]).toEqual({
      type: 'Footer',
      label: 'Book visit',
      'on-click-action': {
        name: 'complete',
        payload: { q1: '${form.q1}', q2: '${form.q2}', q3: '${form.q3}', q4: '${form.q4}', q5: '${form.q5}' },
      },
    })
  })
})

describe('parseFormResponse', () => {
  it('turns ids into option titles and keeps the token', () => {
    const out = parseFormResponse(
      JSON.stringify({ flow_token: 'send-1', q1: ' Asha ', q2: 'o1', q3: ['o0', 'o1'], q4: '2026-12-28', q5: true }),
      form.fields,
    )
    expect(out?.token).toBe('send-1')
    expect(out?.answers.map((a) => [a.key, a.text])).toEqual([
      ['q1', 'Asha'],
      ['q2', '2BHK'],
      ['q3', 'Baner, Wakad'],
      ['q4', '2026-12-28'],
      ['q5', 'Yes'],
    ])
    expect(out?.answers[2].list).toEqual(['Baner', 'Wakad'])
  })

  it('skips blanks, reads old timestamps and rejects bad JSON', () => {
    const out = parseFormResponse(JSON.stringify({ q1: '', q4: String(Date.UTC(2026, 11, 28)) }), form.fields)
    expect(out?.answers).toEqual([{ key: 'q4', label: 'Visit date', text: '2026-12-28', list: undefined, target: null }])
    expect(parseFormResponse('not json', form.fields)).toBeNull()
    expect(parseFormResponse('[1]', form.fields)).toBeNull()
  })

  it('fits answers into custom fields', () => {
    const out = parseFormResponse(JSON.stringify({ q2: 'o0', q3: ['o1'], q5: false }), form.fields)!
    const [size, areas, offers] = out.answers
    expect(checkFieldValue({ field_type: 'select', field_options: { choices: ['1BHK', '2BHK'] }, field_name: 's' }, answerForField(size, 'select')).value).toBe('1BHK')
    expect(checkFieldValue({ field_type: 'multiselect', field_options: {}, field_name: 'a' }, answerForField(areas, 'multiselect')).value).toBe('["Wakad"]')
    expect(checkFieldValue({ field_type: 'boolean', field_options: {}, field_name: 'o' }, answerForField(offers, 'boolean')).value).toBe('no')
  })
})

describe('responses', async () => {
  const { contactPatch, responseSummary } = await import('./responses')
  const answers = [
    { key: 'q1', label: 'Your name', text: 'Asha Rao', target: 'name' as const },
    { key: 'q2', label: 'Email', text: 'Asha@Example.com', target: 'email' as const },
    { key: 'q3', label: 'Flat size', text: '2BHK', target: null },
  ]

  it('fills a missing name and the email', () => {
    expect(contactPatch(answers, { name: null, phone: '+919800000001' })).toEqual({ name: 'Asha Rao', email: 'asha@example.com' })
    expect(contactPatch(answers, { name: '919800000001', phone: '+919800000001' })).toMatchObject({ name: 'Asha Rao' })
    expect(contactPatch(answers, { name: 'Asha R', phone: '+919800000001' })).toEqual({ email: 'asha@example.com' })
    expect(contactPatch([{ key: 'q2', label: 'Email', text: 'not-an-email', target: 'email' }], { name: 'A', phone: null })).toEqual({})
  })

  it('writes a readable chat line', () => {
    expect(responseSummary('Site visit', answers)).toBe(
      'Filled in the form "Site visit"\nYour name: Asha Rao\nEmail: Asha@Example.com\nFlat size: 2BHK',
    )
  })
})
