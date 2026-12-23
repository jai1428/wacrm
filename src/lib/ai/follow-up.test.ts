import { describe, expect, it } from 'vitest'

import { cleanFollowUp, customerOptedOut } from './follow-up'
import type { ChatMessage } from './types'

const chat: ChatMessage[] = [
  { role: 'user', content: 'Is the 2BHK still available?' },
  { role: 'assistant', content: 'Yes! Would you like to visit this weekend?' },
]

describe('cleanFollowUp', () => {
  it('keeps a good nudge and strips quotes', () => {
    expect(cleanFollowUp('"Hi! Just checking if Saturday or Sunday works for the visit?"', chat)).toBe(
      'Hi! Just checking if Saturday or Sunday works for the visit?',
    )
  })

  it('refuses SKIP, placeholders, links, repeats and long texts', () => {
    expect(cleanFollowUp('SKIP', chat)).toBeNull()
    expect(cleanFollowUp('Hi [Name], any update?', chat)).toBeNull()
    expect(cleanFollowUp('Hi {{1}}, any update?', chat)).toBeNull()
    expect(cleanFollowUp('See photos at https://example.com', chat)).toBeNull()
    expect(cleanFollowUp('Yes! Would you like to visit this weekend?', chat)).toBeNull()
    expect(cleanFollowUp('a'.repeat(301), chat)).toBeNull()
    expect(cleanFollowUp('   ', chat)).toBeNull()
  })
})

describe('customerOptedOut', () => {
  it('spots a stop request in the last few customer messages', () => {
    expect(customerOptedOut([...chat, { role: 'user', content: 'Not interested, thanks' }])).toBe(true)
    expect(customerOptedOut([{ role: 'user', content: 'Please STOP messaging' }])).toBe(true)
    expect(customerOptedOut(chat)).toBe(false)
  })
})
