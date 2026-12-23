import { describe, expect, it } from 'vitest'

import { findArticle } from './articles'
import { cleanHelpAnswer, helpSystemPrompt } from './assistant'

describe('help assistant', () => {
  it('grounds the prompt in the given articles only', () => {
    const p = helpSystemPrompt([findArticle('reopen-chat')!])
    expect(p).toContain('ONLY the help articles below')
    expect(p).toContain('Reopen a chat after 24 hours (id: reopen-chat)')
    expect(p).toContain('1. Go to Settings → Inbox')
    expect(p).not.toContain('Send a broadcast')
  })

  it('tidies answers', () => {
    expect(cleanHelpAnswer('  Hi\r\n\n\n\nStep 1  ')).toBe('Hi\n\nStep 1')
  })
})
