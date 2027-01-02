import { describe, expect, it } from 'vitest'

import { runSummary } from './digest-server'

describe('runSummary', () => {
  it('counts sends and shows the first problem', () => {
    expect(runSummary([{ channel: 'notify', target: 'A', status: 'sent', detail: null }])).toBe('Sent 1')
    expect(
      runSummary([
        { channel: 'notify', target: 'A', status: 'sent', detail: null },
        { channel: 'email', target: 'a@x.com', status: 'skipped', detail: 'Email is not set up yet.' },
        { channel: 'whatsapp', target: '+91•••', status: 'failed', detail: 'The message wallet is empty' },
      ]),
    ).toBe('Sent 1, failed 1, skipped 1 (The message wallet is empty)')
  })
})
