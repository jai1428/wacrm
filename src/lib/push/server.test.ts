import { describe, expect, it } from 'vitest'

import { messagePreview } from './server'

describe('push message preview', () => {
  it('uses the text, trimmed and shortened', () => {
    expect(messagePreview('text', '  Hello\n there ')).toBe('Hello there')
    expect(messagePreview('text', 'x'.repeat(200))).toHaveLength(118)
  })
  it('labels media without text', () => {
    expect(messagePreview('image', null)).toBe('Photo')
    expect(messagePreview('audio', '')).toBe('Voice message')
    expect(messagePreview('weird', null)).toBe('New message')
  })
})
