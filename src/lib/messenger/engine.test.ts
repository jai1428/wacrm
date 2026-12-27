import { describe, expect, it } from 'vitest'

import { splitForMessenger, toMessengerOutgoing } from './engine'

describe('splitForMessenger', () => {
  it('keeps short text whole and splits long text at sentence breaks', () => {
    expect(splitForMessenger('Hello')).toEqual(['Hello'])
    const long = `${'a'.repeat(1500)}. ${'b'.repeat(1500)}`
    const parts = splitForMessenger(long)
    expect(parts).toHaveLength(2)
    expect(parts.every((p) => p.length <= 2000)).toBe(true)
    expect(parts[0].endsWith('.')).toBe(true)
  })
})

describe('toMessengerOutgoing', () => {
  it('keeps quick replies on the last text part and passes media through', () => {
    const out = toMessengerOutgoing([
      { kind: 'image', url: 'https://x/y.jpg' },
      { kind: 'text', text: 'Pick one', quickReplies: [{ title: 'Yes', payload: 'yes' }] },
    ])
    expect(out).toEqual([
      { kind: 'image', url: 'https://x/y.jpg' },
      { kind: 'text', text: 'Pick one', quickReplies: [{ title: 'Yes', payload: 'yes' }] },
    ])
  })
})
