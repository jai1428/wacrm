import { describe, expect, it } from 'vitest'
import { isReopenEligible, reopenBodyValues } from './reopen-template'

const base = { status: 'APPROVED', category: 'Marketing', body_text: 'Hi {{1}}, reply to continue our chat.' } as const

describe('reopen template', () => {
  it('accepts simple approved templates', () => {
    expect(isReopenEligible(base)).toBe(true)
    expect(isReopenEligible({ ...base, body_text: 'Reply to continue our chat.' })).toBe(true)
    expect(isReopenEligible({ ...base, header_type: 'text', header_content: 'Still there?' })).toBe(true)
  })

  it('rejects anything needing more than a name', () => {
    expect(isReopenEligible({ ...base, status: 'PENDING' })).toBe(false)
    expect(isReopenEligible({ ...base, category: 'Authentication' })).toBe(false)
    expect(isReopenEligible({ ...base, header_type: 'image' })).toBe(false)
    expect(isReopenEligible({ ...base, header_type: 'text', header_content: 'Hi {{1}}' })).toBe(false)
    expect(isReopenEligible({ ...base, body_text: 'Hi {{1}}, order {{2}} is ready.' })).toBe(false)
    expect(isReopenEligible({ ...base, buttons: [{ type: 'URL', text: 'Open', url: 'https://x.com/{{1}}' }] })).toBe(false)
    expect(isReopenEligible({ ...base, buttons: [{ type: 'QUICK_REPLY', text: 'Yes' }] })).toBe(true)
  })

  it('fills the first name, or "there"', () => {
    expect(reopenBodyValues(base, 'Priya Sharma')).toEqual(['Priya'])
    expect(reopenBodyValues(base, '')).toEqual(['there'])
    expect(reopenBodyValues({ body_text: 'No variables here.' }, 'Priya')).toEqual([])
  })
})
